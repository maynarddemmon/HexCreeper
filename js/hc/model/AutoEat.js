/*  Eating and drinking by itself (a module included in Game; Maynard, 12-29: seeing to a
    whole party's meals is tedious): a piece of yours whose hunger's below the autoEat
    preference's share of its max (cfg.AUTO_EAT.eat, %) eats something it carries, and drinks
    as its thirst is below autoDrink's (cfg.AUTO_EAT.drink), a dose at a time till it isn't;
    0, never. It pays for it as you would (see Eating.playerConsume), and happens when
    auto-collecting does (see Collect.js): after each of your actions and as your turn
    starts, for each that isn't resting or asleep, while no enemy is in sight.
    
    Only what's plain food or drink to it (see mealFor): nothing that could hurt it or make
    it ill, nor get it drunk, nor a drink with something in it that makes it thirstier (salt),
    nor what heals or cures, kept for when you want it. Eaten first:
    what's ready to eat, over what could still be cooked; of those, what spoils soonest; then
    what fills it least. Drunk first: the least there is of something, so what holds it is
    emptied one at a time. With nothing like that, the log says so, once each time it runs
    out. */
(pkg => {
    'use strict';
    
    const {cfg:{AUTO_EAT}} = pkg,
        
        // Each need seen to: the preference it goes by, and what fills it (see
        // Eating.consumeEffects)
        MEALS = [['thirst', 'drink', 'quench'], ['hunger', 'eat', 'satiates']],
        
        // The needs each piece has been said to have nothing for (see above; not saved)
        told = new WeakMap();
    
    pkg.AutoEat = new JS.Module('AutoEat', {
        /*  Whether piece p's need is low enough for it to see to it itself (see above). */
        wantsMeal: function(p, need, how) {
            return this.hasNeeds(p) && this.needValue(p, need) < this.needBounds(p, need).max * AUTO_EAT[how] / 100;
        },
        
        /*  Whether n of a kind does piece p no harm, eaten or drunk: it isn't expected to hurt it
            or make it ill, nor gets it drunk. */
        isPlainFare: function(p, kind, n) {
            return !(this.expectedHarm(p, this.hurtsOf(kind, n)) > 0) && !this.dosesIn(kind, n).some(([k]) => k.absorbed || this.infectChance(p, k) > 0);
        },
        
        /*  What piece p would eat or drink by itself (see above), of what it carries, to fill
            by effect ('satiates' or 'quench'): the item (a flask, for what's in it), or null. */
        mealFor: function(p, effect) {
            const found = [];
            this.eachItem(p, (it, holder) => {
                // (A liquid's what's in a flask; and only drunk: a meal of honey or fat isn't one)
                const liquid = this.isLiquid(it), kind = this.consumedAs(it);
                if (liquid !== (effect === 'quench') || !this.isConsumable(kind)) return;
                const n = Math.min(this.doseOf(it), it.count), does = this.consumeEffects(p, kind, n);
                if (!(does[effect] > 0) || this.isHealing(kind) || !this.isPlainFare(p, kind, n) ||
                    this.dosesIn(kind, n).some(([k]) => k.cures?.length || liquid && this.consumeEffects(p, k).quench < 0)) return;
                found.push({item:liquid ? holder : it, order:liquid ? [it.count] : [kind.cooks ? 1 : 0, it.decayAt ?? Infinity, does[effect]]});
            });
            const before = (a, b) => {
                const i = a.order.findIndex((v, k) => v !== b.order[k]);
                return i >= 0 && a.order[i] < b.order[i];
            };
            return found.reduce((best, f) => !best || before(f, best) ? f : best, null)?.item ?? null;
        },
        
        /*  Each of your pieces (on the map at hand) sees to its thirst and hunger (see
            above). */
        autoEat: function() {
            if (this.over || !(AUTO_EAT.eat > 0 || AUTO_EAT.drink > 0) || this.enemyInSight()) return;
            for (const p of this.piecesOf('player')) {
                if (this.isDown(p)) continue;
                for (const [need, how, effect] of MEALS) {
                    let meal = null;
                    while (this.wantsMeal(p, need, how) && (meal = this.mealFor(p, effect)) && !this.consumeProblem(p, meal.id)) {
                        const was = this.needValue(p, need), what = this.consumeItem(p, meal.id);
                        this.logCombat({kind:'ate', a:this.whoOf(p), how, what});
                        if (!(this.needValue(p, need) > was)) break;
                    }
                    const none = this.wantsMeal(p, need, how) && !meal, said = told.get(p) ?? new Set();
                    if (none && !said.has(need)) this.logCombat({kind:'no-meal', a:this.whoOf(p), how});
                    said[none ? 'add' : 'delete'](need);
                    told.set(p, said);
                }
            }
        }
    });
})(hc);
