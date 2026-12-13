/*  Risks (a module included in Game; Maynard, 12-12: the AI and routing rework, part 1):
    what a cell would cost a piece in HP and action points, on average, stepping onto it
    and ending its turn there, by the odds, for routes and the enemies' plans to weigh.
    It's the piece's own: its resistance and immunities, its saves (see Harms.js), its
    height (how deep a liquid is on it), its Swimming, its agility (slipping). What makes
    up a cell's risk (see riskAt):
        immersion   a liquid that hurts what's in it, as deep as it is (see
                    Swimming.immerse): on the step in and at the turn's end
        drowning    in over its wading depth (see Swimming.mustSwim), the chance it fails
                    its Swimming check times the drowning damage, on the step in and at
                    the turn's end, and its exhaustion's points; in a liquid that can't be
                    swum, lethal
        a gas       a cloud thick enough to hurt (see Gases.js): at the turn's end
        a harm      a harm fixture you know of: its magnitude, on the step in (only your
                    pieces set one off, see Fixtures.useFixture, but the enemies keep off
                    those you know of as they always have)
        a current   one that could sweep it over the brink of a hole (see
                    Swimming.currentOn): lethal
        slipping    the chance it slips there (see Prone.slipChanceAt) times what standing
                    up costs (action points)
    Each harm goes by what it does on average (see Harms.expectedHarm: nothing under the
    minHarm rule's), so a thin film of ichor is nothing, and nothing at all to a creeper,
    which is immune to it. A cell whose HP risk is as much as the piece has left is
    lethal too. A climb is the step's, not the cell's (see Terrain.climbFactor,
    SkillUses.climbChance). */
(pkg => {
    'use strict';
    
    const {FIXTURE_HARM, SKILL_SWIMMING, Parts} = pkg,
        NONE = Object.freeze({enter:0, stay:0, ap:0, lethal:false});
    
    pkg.Risks = new JS.Module('Risks', {
        /*  What cell (x, y) would cost piece p, on average (see above): {enter (HP, the
            step onto it), stay (HP, ending its turn there), ap (action points: standing up
            after slipping, exhaustion after failing to swim), lethal (it could well die
            there: a liquid it can't swim in over its head, a current over the brink, or as
            many HP as it has left)}. */
        riskAt: function(p, x, y) {
            if (!p) return NONE;
            const height = this.heightOf(p),
                liquid = this.liquidOn(x, y);
            let enter = 0, stay = 0, ap = 0, lethal = false;
            if (liquid) {
                if (this.liquidHarms(x, y)) {
                    const e = this.expectedHarm(p, this.immersionOf(liquid.fluids, this.immersionRolls(p, liquid.mm)));
                    enter += e;
                    stay += e;
                }
                if (this.mustSwim(x, y, height)) {
                    if (this.canSwimIn(x, y)) {
                        const all = Parts.total(liquid.fluids),
                            fails = 1 - this.checkChance(p, SKILL_SWIMMING, this.swimDifficulty(p, x, y)) / 100,
                            drowning = this.expectedHarm(p, Object.entries(liquid.fluids)
                                .map(([f, ml]) => ({hurts:pkg.items.get(f)?.drowning ?? {}, scale:ml / all})));
                        enter += fails * drowning;
                        stay += fails * drowning;
                        ap += fails * (this.gameMap.rules.swimExhaustion ?? 0) * this.apRecovery(p);
                    } else {
                        lethal = true;
                    }
                }
                if (this.currentOn(p, x, y)?.brink) lethal = true;
            }
            for (const [id, n] of Object.entries(this.gasAt(x, y) ?? {})) {
                const gas = pkg.gases.get(id);
                if (n >= 1 && this.gasHurts(gas)) stay += this.expectedHarm(p, gas.hurts);
            }
            const harm = this.fixtureAt(x, y, FIXTURE_HARM);
            if (harm) enter += this.expectedHarm(p, this.fixtureHurts(harm, this.fixtureAmount(harm)), {armor:true});
            const slip = this.slipChanceAt(p, x, y);
            if (slip > 0) ap += slip / 100 * this.standUpCost(p);
            if (enter + stay >= this.hpOf(p)) lethal = true;
            return enter || stay || ap || lethal ? {enter, stay, ap, lethal} : NONE;
        },
        
        /*  Whether cell (x, y) would hurt piece p (see riskAt: any HP, or lethal). */
        hurtsAt: function(p, x, y) {
            const r = this.riskAt(p, x, y);
            return r.lethal || r.enter + r.stay > 0;
        },
        
        /*  The risks of cells to pieces (as riskAt), each worked out once: (x, y) =>
            {enter, stay, ap, lethal}, the worst of them for each (the most of each, lethal
            if it's lethal to any), for planning a route or a squad's moves while nothing
            changes. Pieces of one species and height are taken as alike (one of each is
            asked). */
        riskOf: function(pieces) {
            const seen = new Set(),
                some = [].concat(pieces).filter(p => {
                    const k = p.species + '|' + this.heightOf(p) + '|' + p.owner;
                    return !seen.has(k) && seen.add(k);
                }),
                memo = new Map();
            return (x, y) => {
                const k = this.key(x, y);
                let r = memo.get(k);
                if (!r) {
                    const all = some.map(p => this.riskAt(p, x, y));
                    r = all.length === 1 ? all[0] : all.reduce((a, b) => ({
                        enter:Math.max(a.enter, b.enter), stay:Math.max(a.stay, b.stay), ap:Math.max(a.ap, b.ap),
                        lethal:a.lethal || b.lethal
                    }), NONE);
                    memo.set(k, r);
                }
                return r;
            };
        },
        
        /*  What a step onto each cell costs pieces, over its moveCost, by their risks (see
            riskOf): (x, y) => Infinity where it would hurt any of them (they keep off it, for
            now: Maynard, 12-12, your pieces' Go to and Explore halt rather than take
            damage), else its action points as so many steps (of the first of pieces' action
            cost), in tenths of a step (as routes and distances count: see
            Navigation.searchRoute, Terrain.distanceField). */
        riskStepCost: function(pieces) {
            const risk = this.riskOf(pieces),
                first = [].concat(pieces)[0],
                action = first ? Math.max(1, this.actionCost(first)) : 1;
            return (x, y) => {
                const r = risk(x, y);
                return r.lethal || r.enter + r.stay > 0 ? Infinity : r.ap > 0 ? Math.round(10 * r.ap / action) : 0;
            };
        }
    });
})(hc);
