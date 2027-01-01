/*  Risks (a module included in Game; Maynard, 12-12: the AI and routing rework, parts 1
    to 3): what a cell would cost a piece in HP and action points, on average, stepping
    onto it and ending its turn there, by the odds, for routes and the enemies' plans to
    weigh. Your pieces' Go to and Explore keep off where it would hurt them; the squads
    weigh it, keeping off only where it could well kill them (see riskStepCost,
    SquadAI.hazardCost, SquadAI.planSquad); followers keep off where it would hurt each
    (see harmTo, Movement.boardView), and spawning where it would hurt the new piece (see
    probeOf, MapCells.hurtsAt).
    It's the piece's own: its resistance and immunities, its saves (see Harms.js), its
    height (how deep a liquid is on it), its Swimming, its agility (slipping). What makes
    up a cell's risk (see riskAt):
        immersion   a liquid that hurts what's in it, as deep as it is (see
                    Swimming.immerse): on the step in and at the turn's end
        drowning    in over its wading depth (see Swimming.mustSwim), the chance it fails
                    its Swimming check times the drowning damage, on the step in and at
                    the turn's end (if it hasn't swum that turn: see Swimming.swimStep); in a
                    liquid that can't be swum, lethal
        a gas       a cloud thick enough to hurt (see Gases.js): at the turn's end
        sharp footing   what cuts underfoot (broken obsidian: see Heat.cutsAt), less its
                    armor: on the step in
        crystals    those it'd set off, stepping in, by what they do; and for the enemies,
                    those about to burst, staying (see Discharges.dischargeRisk)
        a harm      a harm fixture you know of: its magnitude, on the step in (only your
                    pieces set one off, see Fixtures.useFixture, but the enemies keep off
                    those you know of as they always have)
        a current   one that could sweep it over the brink of a hole (see
                    Swimming.currentOn): lethal
        heat        what a hot liquid beside it does, or ice it's on, or a film of ichor
                    (see Heat.js): at the turn's end, and kept apart (heat), since it's little
                    enough to go through for a while: your pieces' routes go round it if that
                    isn't much further (HEAT_STEPS), and it doesn't stop them, nor followers
        the wind    a steady one's shove at the turn's end, over a ledge or into a hole; an updraft,
                    which drops what stays on it: lethal (see Winds.windRisk)
        a slide     what it'd do to it, going down it (see Slides.slideRisk): lethal, into a
                    hole; the checks it could fail, if it's steep
        slipping    the chance it slips there (see Prone.slipChanceAt) times what standing
                    up costs (action points)
    Each harm goes by what it does on average (see Harms.expectedHarm: nothing under the
    minHarm rule's), so a thin film of acid is nothing, and ichor nothing at all to a
    creeper, which is immune to it. A cell whose HP risk is as much as the piece has left is
    lethal too. A climb is the step's, not the cell's (see Terrain.climbFactor,
    SkillUses.climbChance). */
(pkg => {
    'use strict';
    
    const {FIXTURE_HARM, SKILL_SWIMMING, Parts} = pkg,
        // How many steps further one of your pieces would go to be spared an HP of heat
        HEAT_STEPS = 10,
        NONE = Object.freeze({enter:0, stay:0, heat:0, ap:0, lethal:false});
    
    pkg.Risks = new JS.Module('Risks', {
        /*  What there is on cell (x, y), over it or near enough to it that could cost a piece
            something (see riskAt), so a route needn't look for each of them for each piece;
            null for nothing, as at most cells: {liquid (what lies on it: see
            Swimming.liquidOn; or null), harms (whether that hurts what's in it), slip (how
            slick it is: see Prone.slipAt), air (whether there's a gas), harm (a harm fixture),
            cuts (whether its surface does), wind (whether there's one, or an updraft), slide
            (whether it's one: see Slides.js), hot
            (whether there's heat or cold on it: see Heat.heatOn), charged (whether a fixture that
            discharges is near enough)}. As the board is now: each cell's looked at once, till
            what's on the board or in the air changes (see World.version, airs). */
        hazardsAt: function(x, y) {
            const {world} = this, {version, airs} = world, k = this.key(x, y);
            let c = this._hazards;
            if (c?.version !== version || c.airs !== airs) c = this._hazards = {version, airs, cells:new Map()};
            let retval = c.cells.get(k);
            if (retval === undefined) {
                const f = world.fixtures.get(k), {blows, lifts} = f ? this.fixtureType(f) : {}, {cuts, hurts} = this.surfaceAt(x, y) ?? {},
                    lies = Object.keys(this.terrainAt(x, y)?.mix ?? this.mixAt(x, y) ?? {}).map(id => pkg.items.get(id))
                        .some(part => part?.fluid || part?.slip > 0),
                    air = world.gases.has(k), harm = f?.type === FIXTURE_HARM, wind = !!(blows || lifts), slide = this.slideAt(x, y) > 0,
                    hot = !!hurts || this.givesHeat(x, y) || this.neighbors(x, y).some(([nx, ny]) => this.givesHeat(nx, ny)),
                    charged = this.dischargesNear(x, y, d => d.range).length > 0;
                retval = !(lies || air || harm || wind || slide || cuts || hot || charged) ? null : (harms => ({
                    liquid:lies ? this.liquidOn(x, y) : null, harms, slip:lies ? this.slipAt(x, y) : 0,
                    air, harm, cuts:!!cuts, wind, slide, hot, charged
                }))(lies && this.liquidHarms(x, y));
                c.cells.set(k, retval);
            }
            return retval;
        },
        
        /*  Whether nothing at cell (x, y) could cost any piece anything (see hazardsAt). */
        isHarmless: function(x, y) {return !this.hazardsAt(x, y);},
        
        /*  What cell (x, y) would cost piece p, on average (see above): {enter (HP, the
            step onto it), stay (HP, ending its turn there), heat (HP, by the heat there,
            likewise, but apart from it: see above), ap (action points: standing up
            after slipping, exhaustion after failing to swim), lethal (it could well die
            there: a liquid it can't swim in over its head, a current over the brink, or as
            many HP as it has left)}. */
        riskAt: function(p, x, y) {
            // (What's weighed here, hazardsAt looks for)
            const at = p ? this.hazardsAt(x, y) : null;
            if (!at) return NONE;
            const {liquid} = at;
            let enter = 0, stay = 0, ap = 0, lethal = false;
            if (liquid) {
                if (at.harms) {
                    const e = this.expectedHarm(p, this.immersionOf(liquid.fluids, this.immersionRolls(p, liquid.mm)));
                    enter += e;
                    stay += e;
                }
                if (this.mustSwim(x, y, this.heightOf(p))) {
                    if (this.canSwimIn(x, y)) {
                        const all = Parts.total(liquid.fluids),
                            fails = 1 - this.checkChance(p, SKILL_SWIMMING, this.swimDifficulty(p, x, y)) / 100,
                            drowning = this.expectedHarm(p, Object.entries(liquid.fluids)
                                .map(([f, ml]) => ({hurts:pkg.items.get(f)?.drowning ?? {}, scale:ml / all})));
                        enter += fails * drowning;
                        stay += fails * drowning;
                    } else {
                        lethal = true;
                    }
                }
                if (this.currentOn(p, x, y)?.brink) lethal = true;
            }
            for (const [id, n] of at.air ? Object.entries(this.gasAt(x, y) ?? {}) : []) {
                const hurts = this.gasHarm(pkg.gases.get(id), n);
                if (!hurts) continue;
                const e = this.expectedHarm(p, [hurts]);
                stay += e;
                // (Stepping into a fire, half: see Fires.burnStep)
                if (id === 'fire') enter += e / 2;
            }
            const choking = at.air ? this.chokingAt(x, y) : null;
            if (choking) stay += this.expectedHarm(p, choking);
            const harm = at.harm ? this.fixtureAt(x, y, FIXTURE_HARM) : null;
            if (harm) enter += this.expectedHarm(p, this.fixtureHurts(harm, this.fixtureAmount(harm)), {armor:true});
            const cuts = at.cuts ? this.cutsAt(x, y) : null;
            if (cuts) enter += this.expectedHarm(p, cuts, {armor:true});
            if (at.charged) {
                const near = this.dischargeRisk(p, x, y);
                enter += near.enter;
                stay += near.stay;
            }
            const wind = at.wind ? this.windRisk(p, x, y) : null;
            if (wind) {
                stay += wind.hp;
                lethal ||= wind.lethal;
            }
            const slides = at.slide ? this.slideRisk(p, x, y) : null;
            if (slides) {
                stay += slides.hp;
                lethal ||= slides.lethal;
            }
            const slip = at.slip > 0 ? this.slipChanceAt(p, x, y, at.slip) : 0;
            if (slip > 0) ap += slip / 100 * this.standUpCost(p);
            // (With no heat there, all heatOn has is the foul footing)
            const hot = at.hot ? this.heatOn(x, y, p) : at.harms ? this.foulOn(x, y, p) : [],
                heat = hot.length ? this.expectedHarm(p, hot) : 0;
            if (enter + stay + heat >= this.hpOf(p)) lethal = true;
            return enter || stay || heat || ap || lethal ? {enter, stay, heat, ap, lethal} : NONE;
        },
        
        /*  Whether cell (x, y) would hurt piece p (see riskAt: any HP, or lethal), but for
            its heat, unless heat says to count that. */
        hurtsAt: function(p, x, y, heat = false) {
            const r = this.riskAt(p, x, y);
            return r.lethal || r.enter + r.stay + (heat ? r.heat : 0) > 0;
        },
        
        /*  (p, x, y, lethal) => whether cell (x, y) would hurt piece p (see hurtsAt), or
            with lethal, could well kill it (riskAt's lethal), each piece's risks worked out
            once (see riskOf): for a move's pieces, each keeping off by its own. */
        harmTo: function() {
            const risks = new Map();
            return (p, x, y, lethal = false) => {
                if (!risks.has(p.id)) risks.set(p.id, this.riskOf(p));
                const r = risks.get(p.id)(x, y);
                return r.lethal || (!lethal && r.enter + r.stay > 0);
            };
        },
        
        /*  A piece like one of profile profileId (see Game.addPiece: an enemy's; a creeper,
            without one) would be, not on the board, kept for each: to weigh where one could
            go before it's there (see MapCells.hurtsAt: spawning). */
        probeOf: function(profileId) {
            const {probes} = this.world, k = profileId ?? '';
            if (!probes.has(k)) {
                const p = {
                    id:-1 - probes.size, type:'core', owner:'enemy', x:0, y:0, parentId:null,
                    mapId:this.gameMap.id, rank:this.gameMap.rules.rankBase
                };
                this.giveProfile(p, profileId);
                probes.set(k, p);
            }
            return probes.get(k);
        },
        
        /*  The risks of cells to pieces (as riskAt), each worked out once: (x, y) =>
            {enter, stay, heat, ap, lethal}, the worst of them for each (the most of each, lethal
            if it's lethal to any), for planning a route or a squad's moves while nothing
            changes. Pieces of one species and height are taken as alike (one of each is
            asked). */
        riskOf: function(pieces) {
            const seen = new Set(),
                // (Nor alike if one has crampons on: see Prone.gripOf)
                some = [].concat(pieces).filter(p => {
                    const k = p.species + '|' + this.heightOf(p) + '|' + p.owner + '|' + this.gripOf(p).slip;
                    return !seen.has(k) && seen.add(k);
                }),
                memo = new Map();
            return (x, y) => {
                const k = this.key(x, y);
                let r = memo.get(k);
                if (!r) {
                    const all = some.map(p => this.riskAt(p, x, y));
                    r = all.length === 1 ? all[0] : all.reduce((a, b) => ({
                        enter:Math.max(a.enter, b.enter), stay:Math.max(a.stay, b.stay), heat:Math.max(a.heat, b.heat), ap:Math.max(a.ap, b.ap),
                        lethal:a.lethal || b.lethal
                    }), NONE);
                    memo.set(k, r);
                }
                return r;
            };
        },
        
        /*  What a step onto each cell costs pieces, over its moveCost, by their risks (see
            riskOf), in tenths of a step (as routes and distances count: see
            Navigation.searchRoute, Terrain.distanceField): (x, y) => Infinity where it's
            lethal to any of them; else its HP (stepping in and ending a turn there) times
            hpSteps, steps an HP is worth (Infinity, if not given: they keep off where it
            would hurt them, as your pieces' Go to and Explore do, halting rather than take
            damage: Maynard, 12-12; but for its heat, HEAT_STEPS an HP, at the most), and its
            action points as so many steps (of the first of pieces' action cost). */
        riskStepCost: function(pieces, {hpSteps = Infinity} = {}) {
            const risk = this.riskOf(pieces),
                first = [].concat(pieces)[0],
                action = first ? Math.max(1, this.actionCost(first)) : 1;
            return (x, y) => {
                const r = risk(x, y),
                    hp = r.enter + r.stay;
                if (r.lethal || (hp > 0 && hpSteps === Infinity)) return Infinity;
                return Math.round(10 * ((hp > 0 ? hp * hpSteps : 0) + r.heat * Math.min(HEAT_STEPS, hpSteps) + r.ap / action));
            };
        }
    });
})(hc);
