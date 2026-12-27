/*  Recipes (a module included in Game; Maynard, 12-23): what's made by steeping something in a
    liquid over a fire, by a skill: so far medicine, with First Aid ("like cooking but it uses
    the first aid skill instead"); food with special properties, with Cooking, to come.
    
    A recipe (data/recipes.json5's "recipes"; pkg.recipes): {name, skill (the id of the one
    it takes, trained), with ([item ids]: one or another of them), in (the fluid it's steeped
    in), ml (how much of that for each one of them), turns ([min, max]), difficulty, into (the
    fluid it makes), spoiled (what it is if it goes wrong, or is taken off too soon)}.
    
    A piece of yours trained in the skill, next to a fire hot enough to cook on (the coolest
    of them: the likelier to go well), steeps it (the verb steep) in a flask it can get at
    that holds the liquid, all but pure, and wouldn't burn, for an action: as many of the
    herb as that takes are used up, and the flask is put on the fire's cell, cooking (see
    Cooking.js: item.cooking, with recipe, its id), what's in it spoiled till it's done. Then
    a check of the skill as it was against the cookDifficulty rule's, and it's what the
    recipe makes, or stays spoiled; a turn's notice as cooking's. Left too long, it boils
    dry. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {Subtypes, check, rollD100, rollBetween} = pkg,
        PURE = 0.95,        // how much of what it's steeped in has to be that liquid
        ENOUGH = 0.9,       // ...and how much of it there has to be, of what one takes
        GRACE = 15,         // how many turns it keeps on the fire once it's done (as Cooking's)
        isId = v => typeof v === 'string' && !!v;
    
    pkg.recipes = new Subtypes('recipe', (r, id, at = check.problems()) => at.all(r, [
        ['skill', isId(r.skill), 'should be a skill\'s id'],
        ['with', Array.isArray(r.with) && r.with.length > 0 && r.with.every(isId), 'should be a list of items\' ids'],
        ...['in', 'into', 'spoiled'].map(k => [k, isId(r[k]), 'should be a fluid\'s id']),
        ['ml', check.nonNeg(r.ml) && r.ml > 0, 'should be a number of milliliters, above 0'],
        ['turns', check.natRange(r.turns) && r.turns[0] >= 1, 'should be [min, max] turns, at least 1'],
        ['difficulty', Number.isFinite(r.difficulty), 'should be a number']
    ]) ? {
        skill:r.skill, with:[...r.with], in:r.in, into:r.into, spoiled:r.spoiled, ml:r.ml, turns:[...r.turns], difficulty:r.difficulty
    } : null);
    
    pkg.Recipes = new JS.Module('Recipes', {
        /*  The recipes piece p could make: those whose skill it can use. */
        recipesOf: function(p) {return pkg.recipes.list().filter(r => this.canUseSkill(p, r.skill));},
        
        /*  Whether item it is steeped in one of piece p's recipes (see recipesOf). */
        isHerbFor: function(p, it) {return this.recipesOf(p).some(r => r.with.includes(it.kind));},
        
        /** @private The recipe of piece p's that item herb in flask makes, by what flask
            holds; or null. */
        _recipeFor: function(p, herb, flask) {
            const liquid = this.liquidIn(flask), shares = liquid ? this.liquidShares(liquid) : {};
            return this.recipesOf(p).find(r => r.with.includes(herb.kind) && (shares[r.in] ?? 0) >= PURE) ?? null;
        },
        
        /*  Whether flask holds what one of piece p's recipes steeps something in. */
        isSteepable: function(p, flask) {
            const liquid = this.liquidIn(flask), shares = liquid ? this.liquidShares(liquid) : {};
            return this.recipesOf(p).some(r => (shares[r.in] ?? 0) >= PURE);
        },
        
        /*  The cell next to piece p with the coolest fire it could cook on (see
            Cooking.cooksAt), {x, y}, or null. */
        cookfireBy: function(p) {
            return this.cellsAround(p, 'down').filter(({x, y}) => (x !== p.x || y !== p.y) && this.cooksAt(x, y))
                .sort((a, b) => this.fireOn(a.x, a.y) - this.fireOn(b.x, b.y))[0] ?? null;
        },
        
        /*  How many of the herb recipe takes for what's in flask. */
        herbsFor: function(recipe, flask) {return Math.max(1, Math.round((this.liquidIn(flask)?.count ?? 0) / recipe.ml));},
        
        /*  Why piece p can't steep item herbId in flask flaskId (both that it can get at): ''
            if it can, else 'over', 'player', 'missing', 'steep-in' (it doesn't hold what
            that's steeped in), 'steep-little' (too little of it), 'steep-more' (more of the
            herb: see herbsFor), 'steep-burns' (the flask would), 'nofire' or 'ap'. */
        steepProblem: function(p, herbId, flaskId) {
            if (this.over) return 'over';
            if (p?.owner !== 'player') return 'player';
            const herb = this.reachItem(p, herbId)?.item, flask = this.reachItem(p, flaskId)?.item;
            if (!herb || !flask) return 'missing';
            const recipe = this._recipeFor(p, herb, flask);
            return !recipe ? 'steep-in' : this.liquidIn(flask).count < recipe.ml * ENOUGH ? 'steep-little' :
                herb.count < this.herbsFor(recipe, flask) ? 'steep-more' :
                pkg.solids.getMaterial(this.itemKind(flask).material)?.burns || flask.cooking ? 'steep-burns' :
                !this.cookfireBy(p) ? 'nofire' : this.canAct(p) ? '' : 'ap';
        },
        
        /** @private How likely (%) recipe is to go well for one whose skill is value, over a
            fire so hot (%). */
        _steepDifficulty: function(recipe, hot) {
            return this.rule('cookDifficulty', {difficulty:recipe.difficulty, heat:Math.min(100, hot)}) || 0;
        },
        
        /*  What piece p steeping herb in flask would come to, if it can: {n (how many of the
            herb), chance (%), turns ([min, max]), x, y (the fire's cell), makes (its name)}. */
        steepOdds: function(p, herb, flask) {
            const recipe = this._recipeFor(p, herb, flask), {x, y} = this.cookfireBy(p);
            return {
                n:this.herbsFor(recipe, flask), turns:recipe.turns, x, y, makes:pkg.items.get(recipe.into)?.name ?? recipe.into,
                chance:this.chanceOf(this.skillValue(p, recipe.skill), this._steepDifficulty(recipe, this.fireOn(x, y)))
            };
        },
        
        /*  Piece p steeps item herbId in flask flaskId, if it can (see steepProblem), for an
            action. Returns whether it did. */
        playerSteep: function(p, herbId, flaskId) {
            return this.doAction(p, !this.steepProblem(p, herbId, flaskId), null, () => {
                const herb = this.reachItem(p, herbId), flask = this.reachItem(p, flaskId),
                    recipe = this._recipeFor(p, herb.item, flask.item), {x, y} = this.cookfireBy(p), it = flask.item,
                    what = this.itemLabel({...herb.item, count:this.herbsFor(recipe, it)}), into = this.itemName(it);
                this.useUp(p, herb.holder, herb.item, this.herbsFor(recipe, it));
                this.takeOut(flask.holder, it);
                this.unequip(it);
                this.tidyAround(p);
                this._fillWith(it, recipe.spoiled);
                it.cooking = {
                    state:'raw', left:rollBetween(...recipe.turns, () => this.combatRoll()), value:this.skillValue(p, recipe.skill), by:p.id,
                    recipe:recipe.id
                };
                this.addItem(this.groundAt(x, y, true), it, true);
                this.logCombat({kind:'steep', a:this.whoOf(p), what, into});
                this.fx(x, y, i18n('fx-steeping'), '--place-ink', {});
            });
        },
        
        /** @private What's in flask is all fluid now. */
        _fillWith: function(flask, fluid) {
            const liquid = this.liquidIn(flask);
            liquid.parts = {[fluid]:liquid.count};
        },
        
        /*  What's steeping in flask it, on the fire so hot at (x, y), is done, well or not (see
            Cooking.cookOn). */
        steeped: function(x, y, it, hot) {
            const {value, by, recipe:id} = it.cooking, recipe = pkg.recipes.get(id), p = this.pieces.get(by),
                what = this.itemName({...it, cooking:undefined});
            if (!recipe || !this.liquidIn(it)) {
                delete it.cooking;
                return;
            }
            const difficulty = this._steepDifficulty(recipe, hot),
                well = rollD100(() => this.combatRoll()) <= this.chanceOf(value, difficulty);
            if (well) this._fillWith(it, recipe.into);
            Object.assign(it.cooking, {state:'ready', left:GRACE});
            if (p && this.canUseSkill(p, recipe.skill)) this.earnUseXp(p, recipe.skill, difficulty, well);
            this.foodIsReady(x, y, what, [this.itemLabel(this.liquidIn(it))]);
        },
        
        /*  Flask it, left too long on the fire at (x, y), boils dry (see Cooking.cookOn). */
        boilDry: function(x, y, it) {
            const liquid = this.liquidIn(it);
            delete it.cooking;
            if (liquid) it.inventory.items = it.inventory.items.filter(i => i !== liquid);
            this.addGas(x, y, 'steam', 5);
            this.logCombat({kind:'boiled-dry', what:this.itemName(it)});
            this.fx(x, y, i18n('fx-boiled-dry'), '--miss', {});
        }
    });
})(hc);
