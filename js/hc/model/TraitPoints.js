/*  Buying traits (Maynard, 12-27; a module included in Game): each level up gives a piece
    of yours the traitPointsPerLevel rule's trait points, to buy traits with (piece.
    traitPoints: {available, spent}, saved; a piece from before there were any has those
    for the levels it has: see traitPoints).
    
    A trait can be bought if the data gives it a cost, and once the piece has what it
    requires (its "requires": [entries], each a trait's id, or "a|b|...", any one of them):
    so the traits make trees, their roots those that require nothing. A background's
    starting trait is one it has for nothing (its "traits"), a root for others to buy; a
    piece that buys more of one tree goes deep, one that buys other roots, broad. One it
    has already, from anywhere, can't be bought. What's bought is its own (piece.traits:
    see Traits.gainTrait), and kept.
    
    A plan for a piece's trait points is a list of traits' ids, bought in order (so one can
    require another before it). */
(pkg => {
    'use strict';
    
    const // The ids any one of which will do for entry of a trait's requires (see above)
        anyOf = entry => entry.split('|');
    
    /*  Whether v is what a trait requires, as the data has it (see above), if given. */
    pkg.isTraitRequires = Object.assign(v => v === undefined || (Array.isArray(v) &&
        v.every(s => typeof s === 'string' && anyOf(s).every(id => /^[^-\s]/.test(id)))),
    {says:'a list of trait ids ("a|b", either of them), if given'});
    
    /*  The ids of all the traits trait t's requires name. */
    pkg.traitsRequired = t => t.requires.flatMap(anyOf);
    
    pkg.TraitPoints = new JS.Module('TraitPoints', {
        // ---- The trees ----
        /*  The traits that can be bought (those with a cost), as trees: [{id, depth, root}],
            each after what it's under (the first it requires that's one of these: depth
            1 more than that, 0 for a root, or for one that requires only what can't be
            bought), in the data's order; root, the id of the top of its tree. */
        traitTrees: function() {
            const all = pkg.traits.list().filter(t => t.cost > 0), ids = new Set(all.map(t => t.id)),
                under = t => pkg.traitsRequired(t).find(id => ids.has(id) && id !== t.id) ?? null,
                out = [], done = new Set(),
                add = (t, depth, root) => {
                    if (done.has(t.id)) return;
                    done.add(t.id);
                    out.push({id:t.id, depth, root});
                    for (const kid of all) if (under(kid) === t.id) add(kid, depth + 1, root);
                };
            for (const t of all) if (under(t) === null) add(t, 0, t.id);
            // (Those that only require each other: nobody can buy them, but they show)
            for (const t of all) add(t, 0, t.id);
            return out;
        },
        
        /*  What trait id requires (its requires' entries) that's not among have, a Set of
            ids. */
        traitLacks: function(id, have) {
            return (pkg.traitById(id)?.requires ?? []).filter(entry => !anyOf(entry).some(r => have.has(r)));
        },
        
        // ---- Points ----
        /*  Piece p of yours' trait points, {available, spent}: made now, if it has none,
            with those for each level up to the one it's at. */
        traitPoints: function(p) {
            return p.traitPoints ??= {available:this.traitPointsFor(p, 1), spent:0};
        },
        
        /*  The trait points going up from level from to the level piece p is at gives: the
            traitPointsPerLevel rule's, of each new level. */
        traitPointsFor: function(p, from) {
            const vars = this.statVars(p);
            let n = 0;
            for (let level = from + 1; level <= p.level; level++) {
                n += Math.max(0, Math.floor(this.rule('traitPointsPerLevel', {...vars, level}))) || 0;
            }
            return n;
        },
        
        /*  What's wrong with plan (see above) for piece p, or '' if nothing: 'trait' (one that
            can't be bought, or that it has, or twice), 'requires' (one it hasn't what it
            requires for, before it) or 'points' (more than it has). */
        traitPlanProblem: function(p, plan) {
            const have = new Set(this.traitIds(p));
            for (const id of plan) {
                if (!(pkg.traits.get(id)?.cost > 0) || have.has(id)) return 'trait';
                if (this.traitLacks(id, have).length) return 'requires';
                have.add(id);
            }
            return this.traitPlanCost(plan) > this.traitPoints(p).available ? 'points' : '';
        },
        
        /*  What plan (see above) costs. */
        traitPlanCost: function(plan) {return plan.reduce((n, id) => n + (pkg.traits.get(id)?.cost ?? 0), 0);},
        
        /*  Plan without id, or any it then hasn't what it requires for (piece p). */
        traitPlanWithout: function(p, plan, id) {
            const have = new Set(this.traitIds(p)), out = [];
            for (const t of plan) {
                if (t === id || this.traitLacks(t, have).length) continue;
                have.add(t);
                out.push(t);
            }
            return out;
        },
        
        /*  Your piece p buys the traits of plan (see traitPlanProblem). Returns whether it
            did. */
        spendTraitPoints: function(p, plan) {
            const done = p?.owner === 'player' && this.pieces.has(p.id) && !this.traitPlanProblem(p, plan);
            if (done) {
                const cost = this.traitPlanCost(plan), points = this.traitPoints(p);
                for (const id of plan) this.gainTrait(p, id);
                points.available -= cost;
                points.spent += cost;
            }
            return done;
        },
        
        /*  Piece p as it would be with plan bought: a copy, its stats and max HP as they'd
            be (for the character sheet's preview). */
        withTraitPlan: function(p, plan) {
            if (!plan.length) return p;
            const q = {...p, traits:[...p.traits ?? [], ...plan]},
                was = this.templateOf(p).base, now = this.templateOf(q).base;
            return this.withStats(q, Object.fromEntries(pkg.STATS.map(s => [s, (now[s] ?? 0) - (was[s] ?? 0)])));
        }
    });
})(hc);
