/*  Cooking (a module included in Game; Maynard, 12-23): food put on a fire next to a piece of
    yours, or on lava ("place it on the fire and... recollect it say 15-20 turns later. If you
    wait too long it starts to burn up like fuel"). Anyone can: Cooking the skill makes it
    likelier, and what it makes special is to come.
    
    What can be cooked has "cooks", {into, burnt (the ids of what it becomes, done well and
    not), turns ([min, max]), difficulty} (see items.json5). Up to AT_ONCE of it go on at a
    time, for an action, onto the fire's cell; they're then "cooking" (item.cooking, saved
    with it: {state, left, value (the cook's Cooking then), by (its id), recipe (what's
    steeping in a flask: see Recipes.js)}):
        raw    till left turns more in a fire of COOKS % or more (it waits, if that dies
               down); it isn't fuel meanwhile. Then each is cooked, or burnt, by a roll of
               its own against the cook's value then and the cookDifficulty rule's (of its
               difficulty, and the fire's heat then, %: too hot a fire's harder to cook on)
        ready  said so, in the log, on the board, and by stopping what goes by itself (see
               AutoPilot), for GRACE turns more in the fire
        over   it burns, as any fuel does, and dried out, more readily (see fuelOn)
    Taken off the fire, it's as it is: cooked, or raw, to be begun again (see Items.takeOut).
    
    A cook trained in it learns by it, once each time. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {isObj, rollD100, rollBetween, isIntOfAtLeast} = pkg,
        SKILL = 'cooking',
        AT_ONCE = 5,        // how many are put on at a time
        COOKS = 20,         // how hot a fire has to be to cook on, %
        GRACE = 15,         // how many turns what's done keeps in the fire before it burns
        RAW = 'raw', READY = 'ready', OVER = 'over',
        isId = v => typeof v === 'string' && !!v;
    
    /*  An item kind's cooks as the data has it (see above), made usable; null for none,
        undefined if it doesn't make sense. */
    pkg.parseCooks = v => {
        if (v === undefined || v === null) return null;
        const {into, burnt, turns, difficulty = 0} = isObj(v) ? v : {};
        return isId(into) && isId(burnt) && pkg.check.natRange(turns) && turns[0] >= 1 && Number.isFinite(difficulty) ?
            {into, burnt, turns:[...turns], difficulty} : undefined;
    };
    
    /*  Whether an item's cooking, as saved, makes sense. */
    pkg.isCooking = c => isObj(c) && [RAW, READY, OVER].includes(c.state) && isIntOfAtLeast(c.left, 0) && Number.isFinite(c.value) &&
        (c.recipe === undefined || isId(c.recipe));
    
    pkg.Cooking = new JS.Module('Cooking', {
        /*  Whether item it could be put on a fire: it cooks, and isn't on one. */
        isCookable: function(it) {return !!this.itemKind(it).cooks && !it.cooking;},
        
        /*  Whether piece p carries something to cook. */
        hasCookable: function(p) {
            let any = false;
            this.eachItem(p, it => {any ||= this.isCookable(it);});
            return any;
        },
        
        /*  Whether there's fire enough on (x, y) to cook on, and room to put things there. */
        cooksAt: function(x, y) {return this.fireOn(x, y) >= COOKS && !this.isWall(x, y) && !this.fixtureBlocks(x, y);},
        
        /*  How likely (%) each of a kind that cooks is to be done well by a cook whose Cooking
            is value, over a fire so hot (%). */
        cookChance: function(value, kind, hot) {
            return this.chanceOf(value, this.cookDifficulty(kind, hot));
        },
        cookDifficulty: function(kind, hot) {
            return this.rule('cookDifficulty', {difficulty:kind.cooks.difficulty, heat:Math.min(100, hot)}) || 0;
        },
        
        /*  What piece p putting item it on the fire at (x, y) would come to: {n (how many),
            chance (% each), turns ([min, max])}. */
        cookOdds: function(p, it, x, y) {
            const kind = this.itemKind(it);
            return {
                n:Math.min(AT_ONCE, it.count), chance:this.cookChance(this.skillValue(p, SKILL), kind, this.fireOn(x, y)),
                turns:kind.cooks.turns
            };
        },
        
        /*  Why piece p can't cook item id (that it can get at) on (x, y): '' if it can, else
            'over', 'player', 'missing', 'uncookable', 'here' (it's standing there), 'nofire'
            or 'ap'. */
        cookProblem: function(p, id, x, y) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null;
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !found ? 'missing' :
                !this.isCookable(found.item) ? 'uncookable' : x === p.x && y === p.y ? 'here' :
                !this.cooksAt(x, y) || !this.cellsAround(p, 'down').some(c => c.x === x && c.y === y) ? 'nofire' :
                this.canAct(p) ? '' : 'ap';
        },
        
        /*  Piece p puts up to AT_ONCE of item id on the fire at (x, y), if it can (see
            cookProblem), for an action. Returns whether it did. */
        playerCook: function(p, id, x, y) {
            return this.doAction(p, !this.cookProblem(p, id, x, y), null, () => {
                const {item, holder} = this.reachItem(p, id), kind = this.itemKind(item),
                    some = this.takeOut(holder, item, Math.min(AT_ONCE, item.count));
                this.unequip(some);
                this.tidyAround(p);
                const what = this.itemLabel(some);
                some.cooking = {
                    state:RAW, left:rollBetween(...kind.cooks.turns, () => this.combatRoll()), value:this.skillValue(p, SKILL), by:p.id
                };
                this.addItem(this.groundAt(x, y, true), some, true);
                this.logCombat({kind:'cook', a:this.whoOf(p), what});
                this.fx(x, y, i18n('fx-cooking'), '--place-ink', {});
            });
        },
        
        /*  A turn of what's cooking on cell (x, y), in a fire so hot (see Fires._burnCell). */
        cookOn: function(x, y, hot) {
            if (hot < COOKS) return;
            for (const it of [...this.gameMap.ground.get(this.key(x, y))?.inventory.items ?? []]) {
                const c = it.cooking;
                if (!c || c.state === OVER || --c.left > 0) continue;
                if (c.recipe) {
                    if (c.state === READY) this.boilDry(x, y, it); else this.steeped(x, y, it, hot);
                } else if (c.state === READY) {
                    Object.assign(c, {state:OVER, left:0});
                    this.logCombat({kind:'cook-over', what:this.itemLabel({...it, cooking:undefined})});
                    this.fx(x, y, i18n('fx-cook-over'), '--miss', {});
                } else {
                    this._cooked(x, y, it, hot);
                }
            }
        },
        
        /** @private Food it, on the fire so hot at (x, y), is done, each well or not (see
            above). */
        _cooked: function(x, y, it, hot) {
            const {value, by} = it.cooking, kind = this.itemKind(it), {into, burnt} = kind.cooks,
                chance = this.cookChance(value, kind, hot), ground = this.groundAt(x, y, true), what = this.itemName({...it, cooking:undefined}), got = [],
                p = this.pieces.get(by);
            let well = 0;
            for (let i = 0; i < it.count; i++) if (rollD100(() => this.combatRoll()) <= chance) well++;
            this.takeOut(ground, it);
            for (const [id, n] of [[into, well], [burnt, it.count - well]]) {
                if (!n) continue;
                const done = this.makeItem(id, n);
                got.push(this.itemLabel(done));
                done.cooking = {state:READY, left:GRACE, value};
                this.addItem(ground, done, true);
            }
            if (p && this.canUseSkill(p, SKILL)) this.earnUseXp(p, SKILL, this.cookDifficulty(kind, hot), well * 2 >= it.count);
            this.foodIsReady(x, y, what, got);
        },
        
        /*  What was on the fire at (x, y) is done: got ([labels]) of it, said so (see above). */
        foodIsReady: function(x, y, what, got) {
            this.foodReady = (this.foodReady ?? 0) + 1; // (what goes by itself stops: see AutoPilot.js)
            this.logCombat({kind:'cooked', what, got});
            this.fx(x, y, i18n('fx-cooked'), '--gain', {});
        },
        
        /*  What item it is, on a fire, as its name says it ("raw meat (cooking)"), or null. */
        cookTag: function(it) {return it.cooking ? i18n('cook-' + it.cooking.state) : null;}
    });
})(hc);
