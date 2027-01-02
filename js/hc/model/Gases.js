/*  Gases (a module included in Game): what hangs in the air over a cell: gases, and what's
    fine enough to float (smoke, spores, dust), each kind (data/environs.json5's "gases") so
    much of it there. It's a mixture (Maynard, 12-23: "a hex might be 10% smoke, 20% steam and
    70% air"), as what lies on a cell is: each kind's share, in % of the air a piece breathes
    there, the first 2 meters over the ground however high the ceiling is (so a liter of water
    boils to about 85% of a cell of steam); what's left over is air (see airAt). A puffball
    fungus releases spores when it's hit (see FixtureKinds.js, spores; Fixtures.damageFixture),
    the harder the more.
    
    Never more than 100%: what's put where there's no room for it (see addGas) is pushed out,
    the whole mixture alike, to the nearest cells with room, those nearest first; as far as
    PUSHED cells, past which (a shut room, full) it's lost. That's all the pressure there is.
    
    Each turn, in the maps in play (see gasStep): every piece on a cell where there's at least
    so much of a gas (its kind's at) is healed (if it's hurt) or hurt by that kind's heals or
    hurts, each time using up so much of it (its spent); then each cell's cloud gives its
    kind's spread (a share) to the open cells round it, shared among them, and loses its fade
    (a share) to nothing, all from where things stood at the start of the step; what's left
    thinner than TRACE is gone. So a denser cloud (a harder hit) heals or hurts for longer, and
    spreads further. It isn't stopped by how high the ground is, nor does it rise or sink
    (Maynard, 12-23: "for now keep it simple"); a wall stops it, and what's shut (a door: see
    FixtureKinds.js, stopsGas; isAiry).
    
    What's in the air is in the way of sight, of yours and theirs (Maynard, 12-23: "thick
    smoke blocks sight both ways, but not shots"; see airThrough, Sight.canSee), and what's
    left of the air may be too little to breathe (see chokingAt).
    
    What fades of a kind that leaves something (smoke ash, dust dust, steam water: its leaves)
    comes down on its cell, once there's FALL mL of it there, or the cloud's gone.
    
    Some things give one off, all the time or now and then (a steam vent: see Fixtures.js,
    emits), and a gust raises the sand it blows over (see raiseDust).
    
    A gust of wind carries it all CARRIED cells downwind, thinning it as it goes (see
    blowGases, Gusts.js).
    
    The clouds (World.gases: key -> {x, y, parts:{gas id:%}, fallen ({part:mL}, what's to
    come down yet, if anything)}) are saved with their maps. A harmful one (enough of a gas
    that hurts) counts as harm to your pieces' routes (see Fixtures.isHarm). */
(pkg => {
    'use strict';
    
    const {Subtypes, isObj} = pkg,
        
        {TERRAIN_CELL_AREA:AREA} = pkg,
        FULL = 100,     // all of a cell's air, %
        TRACE = 0.25,   // a cloud thinner than this is gone, %
        PUSHED = 12,    // how many cells off what there's no room for is pushed
        FALL = 50 * AREA, // how much of what's settling comes down at once, mL
        LEAST = AREA,   // ...and the least that does, as the last of a cloud goes
        BLOWN = 10,     // how deep what a gust raises has to lie, mm
        CARRIED = 4,    // how many cells a gust carries a cloud
        STAYS = 0.1,    // ...and the share of it left behind where it was
        
        total = parts => pkg.Parts.total(parts),
        
        isShare = v => Number.isFinite(v) && v >= 0 && v <= 1,
        isPoints = v => Number.isFinite(v) && v >= 0;
    
    /*  The kinds of gas: {id:{name, description, color, murk, blinds, gives, heals, hurts,
        scales, at, spent, fade, spread, leaves}}: blinds, how much of its murk (below) is in
        the way of sight (1 if not given; 0, it's only for looks); gives, {effect, turns}, the
        effect (see Effects.js) it gives each piece in it that breathes, for so many turns from
        each it's in it (smoke: coughing), or null; flame, {color, radius, strength}, for what's
        drawn as flames (fire), the light it gives, a cell full of it (or null: it's a cloud);
        radiates, what a cell full of it does to a piece on each beside it (see Heat.js), or
        null; above, how much of it there has to be before any drifts off, and only what's over
        that does (spreadAbove; 0); color, how it's drawn (any CSS color; see RenderGL.build);
        murk, how hard it is to see through (5 if not given; 0, it's clear): n% of it lets
        exp(-murk * n / 100) of what's behind it through (see murkOf); heals, HP a turn to each
        piece in it (0 if not given; a heals map by damage type: see Vitals.healMap), hurts,
        what it does to each piece in it a turn by damage type (amounts: points, [min, max],
        "crit" and a save, as any harm: see Harms.js; null if nothing), less its resistance;
        scales, whether that's what a cell full of it does, less of it as much less (steam:
        false if not given); at, the least % of it that does any of that (5), and spent, how
        much of it each time uses up (0); fade and spread, the shares of it a turn that are gone
        and that drift to the cells round it (0.1 and 0.2 if not given); leaves, what comes down
        of it as it fades: {kind (a loose material's or a fluid's id), ml (for each 1% of it)},
        or null. */
    pkg.gases = new Subtypes('gas', (e, id, at = pkg.check.problems()) => {
        const own = {
            color:e.color, murk:e.murk ?? 5, blinds:e.blinds ?? 1, gives:e.gives ? {effect:e.gives.effect, turns:e.gives.turns ?? 1} : null, heals:e.heals ?? 0, hurts:e.hurts ?? null, scales:e.scales ?? false,
            above:e.spreadAbove ?? 0, flame:e.flame ?? null, radiates:e.radiates ?? null,
            at:e.at ?? 5, spent:e.spent ?? 0, fade:e.fade ?? 0.1, spread:e.spread ?? 0.2,
            leaves:e.leaves ? {kind:e.leaves.kind, ml:e.leaves.ml} : null
        };
        // (Each that's wrong, why: see Check.js)
        return at.all(e, [
            ['color', pkg.check.text],
            ['heals', pkg.Damage.isMap(own.heals, isPoints, {number:true}), 'should be HP, or {damage type:HP}'],
            ['hurts', own.hurts === null || pkg.Damage.isHarm(own.hurts), 'should be ' + pkg.Damage.isHarm.says],
            ['fade', isShare(own.fade), 'should be a number from 0 to 1'],
            ['spread', isShare(own.spread) && !(own.spread + own.fade > 1), 'should be a number from 0 to 1, and no more than that with fade'],
            ['murk', isPoints(own.murk), 'should be a number, at least 0'],
            ['blinds', isShare(own.blinds), 'should be a number from 0 to 1'],
            ['gives', !own.gives || (typeof own.gives.effect === 'string' && Number.isInteger(own.gives.turns) && own.gives.turns > 0), 'should be {effect (its id), turns}'],
            ['spreadAbove', isPoints(own.above) && own.above <= FULL, 'should be a %'],
            ['flame', !own.flame || (typeof own.flame.color === 'string' && isPoints(own.flame.radius) && isPoints(own.flame.strength)), 'should be {color, radius, strength}'],
            ['radiates', own.radiates === null || pkg.Damage.isHarm(own.radiates), 'should be ' + pkg.Damage.isHarm.says],
            ['scales', typeof own.scales === 'boolean', 'should be true or false'],
            ['at', isPoints(own.at) && own.at > 0 && own.at <= FULL, 'should be a % above 0, at most 100'],
            ['spent', isPoints(own.spent), 'should be a %, at least 0'],
            ['leaves', !own.leaves || (typeof own.leaves.kind === 'string' && isPoints(own.leaves.ml)), 'should be {kind (an item\'s id), ml}']
        ]) ? own : null;
    });
    
    pkg.Gases = new JS.Module('Gases', {
        /*  Whether gas can be over cell (x, y): one that's made (see GameMap.isMade), and
            not a wall (open ground, a column or a hole, whatever stands on it), nor shut (a
            door: see FixtureKinds.js, stopsGas). */
        isAiry: function(x, y) {
            const m = this.mapAt(x, y);
            if (!m?.isMade(x, y) || m.classOf(this.terrainAt(x, y)) === 'wall') return false;
            const f = this.world.fixtures.get(this.key(x, y));
            return !f || !(this.fixtureValue(f, 'stopsGas') > 0);
        },
        
        /*  The gases over cell (x, y), {gas id:%}, or null if none. */
        gasAt: function(x, y) {return this.world.gases.get(this.key(x, y))?.parts ?? null;},
        
        /*  How much of what's over cell (x, y) is air, % (100 where there's nothing else). */
        airAt: function(x, y) {return Math.max(0, FULL - total(this.gasAt(x, y)));},
        
        /*  How much of what's over cell (x, y) there is to breathe, or for a fire to burn: air,
            % (see airAt), and what a fire takes up, which is air too. */
        breathableAt: function(x, y) {return this.airAt(x, y) + (this.gasAt(x, y)?.fire ?? 0);},
        
        /*  How much of the sight through cell (x, y) what's in the air there lets by, 0 to 1
            (see blinds, Sight.canSee). */
        airThrough: function(x, y) {
            const parts = this.world.gases.size ? this.gasAt(x, y) : null;
            return parts ? Object.entries(parts).reduce((n, [id, v]) => {
                const gas = pkg.gases.get(id);
                return gas ? n * Math.exp(-gas.murk * gas.blinds * v / FULL) : n;
            }, 1) : 1;
        },
        
        /*  Whether piece p breathes (Maynard, 12-23: the undead don't): what's wholly immune to
            suffocation needn't. */
        breathes: function(p) {return this.immunityFor(p, 'suffocation') < 100;},
        
        /*  What there being so little air over cell (x, y) does to what breathes there a turn,
            as a harm (see Harms.js), by the choking rule, of air (%: see breathableAt), or null. */
        chokingAt: function(x, y) {
            if (!this.gasAt(x, y)) return null;
            const n = this.rule('choking', {air:this.breathableAt(x, y)}) || 0;
            return n > 0 ? {suffocation:n} : null;
        },
        
        /*  How much of what's behind it n % of gas (a kind of gas) hides, 0 to 1 (see murk). */
        murkOf: (gas, n) => 1 - Math.exp(-gas.murk * n / FULL),
        
        /*  Puts amount (%) of gas id in the air over cell (x, y), if it can be there (see
            isAiry), what there's no room for pushed out (see above). own: from what's shut there
            itself (a door burning), so it is, till it drifts off. */
        addGas: function(x, y, id, amount, own = false) {
            if (!(amount > 0) || !pkg.gases.get(id) || !(this.isAiry(x, y) || own && !this.isWall(x, y) && !!this.mapAt(x, y)?.isMade(x, y))) return;
            const k = this.key(x, y),
                gases = this.world.gases,
                c = gases.get(k) ?? {x, y, parts:{}};
            c.parts[id] = (c.parts[id] ?? 0) + amount;
            gases.set(k, c);
            this.world.airs++;
            this._pushOut(c);
        },
        
        /** @private Cloud c, if there's more than there's room for in its cell, is pushed out
            (see above): ring by ring of the cells gas can go to from it, each ring filled
            before the next, all of it sharing what's pushed by how much room each has. Fire
            (flame) stays, and pushes the rest out: but where there's nowhere for that to go, it
            stays, and there's less fire. */
        _pushOut: function(c) {
            const all = total(c.parts);
            let over = all - FULL;
            if (!(over > 1e-9)) return;
            const {gases} = this.world,
                flames = Object.keys(c.parts).filter(id => pkg.gases.get(id)?.flame),
                // (More fire than there's room for is no more fire)
                fire = flames.reduce((n, id) => n + (c.parts[id] = Math.min(FULL, c.parts[id])), 0),
                rest = total(c.parts) - fire,
                seen = new Set([this.key(c.x, c.y)]);
            over = fire + rest - FULL;
            if (!(rest > 0) || !(over > 0)) return;
            const mix = Object.entries(c.parts).filter(([id]) => !flames.includes(id)).map(([id, n]) => [id, n / rest]);
            for (const [id, share] of mix) c.parts[id] = (rest - over) * share;
            for (let ring = [[c.x, c.y]], i = 0; i < PUSHED && over > 1e-9 && ring.length; i++) {
                const next = [];
                for (const [x, y] of ring) {
                    for (const [nx, ny] of this.neighbors(x, y)) {
                        const k = this.key(nx, ny);
                        if (seen.has(k)) continue;
                        seen.add(k);
                        if (this.isAiry(nx, ny)) next.push([nx, ny]);
                    }
                }
                const rooms = next.map(([x, y]) => this.airAt(x, y)), room = rooms.reduce((n, v) => n + v, 0),
                    goes = Math.min(over, room);
                if (goes > 0) {
                    next.forEach(([x, y], j) => {
                        const n = goes * rooms[j] / room;
                        if (!(n > 0)) return;
                        const k = this.key(x, y), to = gases.get(k) ?? {x, y, parts:{}};
                        for (const [id, share] of mix) to.parts[id] = (to.parts[id] ?? 0) + n * share;
                        gases.set(k, to);
                    });
                }
                over -= goes;
                ring = next;
            }
            if (!(over > 1e-9) || !(fire > 0)) return;
            for (const id of flames) c.parts[id] = Math.max(0, c.parts[id] - over * c.parts[id] / fire);
            for (const [id, share] of mix) c.parts[id] += Math.min(over, fire) * share;
        },
        
        /*  Releases amount (%) of gas id round cell (x, y): shared between it and the cells round
            it that gas can be over (see isAiry). */
        releaseGas: function(x, y, id, amount) {
            const cells = [[x, y], ...this.neighbors(x, y)].filter(([cx, cy]) => this.isAiry(cx, cy));
            for (const [cx, cy] of cells) this.addGas(cx, cy, id, amount / cells.length);
        },
        
        /*  Whether gas (a kind of gas) hurts (see above). */
        gasHurts: gas => !!gas?.hurts && Object.values(gas.hurts).some(v => pkg.Damage.amountOf(v).max > 0),
        
        /*  What n % of gas (a kind of gas) does to a piece in it a turn, as a harm (see
            Harms.js: {hurts, scale}), or null if it's too thin, or does none. */
        gasHarm: function(gas, n) {
            return gas && n >= gas.at && this.gasHurts(gas) ? {hurts:gas.hurts, scale:gas.scales ? n / FULL : 1} : null;
        },
        
        /*  Whether a gas that hurts is thick enough over cell (x, y) to (see above), or it
            leaves too little air to breathe. */
        isGasHarm: function(x, y) {
            const parts = this.gasAt(x, y);
            return !!parts && (!!this.chokingAt(x, y) || Object.entries(parts).some(([id, n]) => !!this.gasHarm(pkg.gases.get(id), n)));
        },
        
        /*  A turn of the clouds in the maps in play, live (see above). */
        gasStep: function(live) {
            const {gases} = this.world, burnt = [];
            // (What's burning, by how hot it was: see Fires.js; what it makes, once that's stirred)
            for (const m of live) this.withMap(m, () => burnt.push(this.burnFires()));
            if (gases.size) this._stirGases(live);
            if (this.over) return;
            for (const {made, lit} of burnt) {
                for (const [x, y, id, n] of made) this.addGas(x, y, id, n, true);
                for (const at of lit) this.kindle(...at);
            }
            for (const m of live) this.withMap(m, () => this.emitGases());
            // (An altar that wants a fire, and has one now: see Fixtures.tendAltars)
            for (const m of live) this.withMap(m, () => this.tendAltars());
        },
        
        /*  What gives off gas in the current map does (a steam vent: see FixtureKinds.js, emits),
            at a turn's end, once what was there has done what it does: so it's seen coming
            before it hurts. What keeps itself so (a fire pit: upTo) is made up to that; with
            only those (kept), as a map's made. */
        emitGases: function(kept = false) {
            for (const f of this.fixturesToTick().emitters) {
                const {gas, amount, upTo} = this.fixtureType(f).emits, much = this.emitting(f);
                if (upTo) {
                    this.addGas(f.x, f.y, gas, Math.min(kept ? upTo : amount * much, upTo - (this.gasAt(f.x, f.y)?.[gas] ?? 0)));
                } else if (much > 0 && !kept) {
                    this.addGas(f.x, f.y, gas, amount * much);
                }
            }
        },
        
        /*  What's in the air does to the fixtures there that only some kinds of damage harm (see
            FixtureKinds.js, immunities) what it does to a piece, less what they're immune to
            and their DR (Maynard, 12-30: fire, to a slime puddle). What burns, burns: see
            Fires.js. */
        gasFixtures: function() {
            for (const f of [...this.fixturesToTick().frail]) {
                const {immunities, hardness} = this.fixtureType(f);
                let harm = 0;
                for (const [id, n] of Object.entries(this.gasAt(f.x, f.y) ?? {})) {
                    const h = this.gasHarm(pkg.gases.get(id), n);
                    for (const [type, v] of Object.entries(h?.hurts ?? {})) {
                        harm += this.rollHarmAmount(v) * h.scale * (1 - pkg.Damage.valueOf(immunities, type) / FULL);
                    }
                }
                const dmg = Math.round(harm - hardness);
                if (dmg > 0) this.hurtFixture(f, dmg);
            }
        },
        
        /** @private A turn of what's in the air (see gasStep). */
        _stirGases: function(live) {
            const {gases} = this.world,
                mine = [...gases].filter(([, c]) => live.some(m => m.has(c.x, c.y)));
            // What they do to the pieces in them
            for (const [k, c] of mine) {
                const p = this.pieces.get(this.world.board.get(k));
                if (!p) continue;
                const breathes = this.breathes(p), choking = breathes ? this.chokingAt(c.x, c.y) : null;
                for (const [id, n] of Object.entries(c.parts)) {
                    const gas = pkg.gases.get(id);
                    if (!gas || n < gas.at || !this.pieces.has(p.id)) continue;
                    let used = false;
                    if (gas.gives && breathes) this.extendEffect(p, gas.gives.effect, gas.gives.turns);
                    if (gas.heals && this.isHurt(p)) used = this.healMap(p, gas.heals) > 0 || used;
                    const hurts = this.gasHarm(gas, n);
                    if (hurts) {
                        // (Less its resistance, or none if it's immune: see Harms.harmParts)
                        // (Too little to matter: nothing shown or logged)
                        const harm = this.harmParts(p, [hurts]);
                        if (!harm.slight) {
                            this.logCombat({kind:'gas', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100, gas:gas.name});
                            if (!(harm.total > 0)) this.fx(p.x, p.y, '0', '--miss', {});
                        }
                        this.dealHarm(p, harm);
                        used = true;
                    }
                    if (used) c.parts[id] = Math.max(0, n - gas.spent);
                    if (this.over) return;
                }
                if (choking && this.pieces.has(p.id)) {
                    const harm = this.harmParts(p, choking);
                    if (harm.total > 0) this.logCombat({kind:'choke', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100});
                    this.dealHarm(p, harm, {bleeds:false});
                    if (this.over) return;
                }
            }
            this.gasFixtures();
            // Drifting and fading, from where things stood
            const next = new Map();
            for (const [k, c] of mine) {
                const fallen = c.fallen ?? {};
                const open = this.neighbors(c.x, c.y).filter(([x, y]) => this.isAiry(x, y));
                for (const [id, n] of Object.entries(c.parts)) {
                    const gas = pkg.gases.get(id);
                    if (!gas || !(n > 0)) continue;
                    if (gas.leaves) fallen[gas.leaves.kind] = (fallen[gas.leaves.kind] ?? 0) + n * gas.fade * gas.leaves.ml;
                    // (What a steady wind there carries off: see Winds.js)
                    const wind = this.carriedGas(c.x, c.y, gas, n), left = n - (wind?.n ?? 0),
                        spread = open.length ? Math.max(0, left - gas.above) * gas.spread : 0,
                        stays = left - spread - left * gas.fade,
                        add = (x, y, key, v) => {
                            const d = next.get(key) ?? {x, y, parts:{}};
                            d.parts[id] = (d.parts[id] ?? 0) + v;
                            next.set(key, d);
                        };
                    if (stays > 0) add(c.x, c.y, k, stays);
                    if (wind) add(...wind.to, this.key(...wind.to), wind.n * (1 - gas.fade));
                    for (const [x, y] of open) add(x, y, this.key(x, y), spread / open.length);
                }
                gases.delete(k);
                if (total(fallen) > 0) {
                    const d = next.get(k) ?? {x:c.x, y:c.y, parts:{}};
                    d.fallen = fallen;
                    next.set(k, d);
                }
            }
            const full = [];
            for (const [k, c] of next) {
                // (One there already: in a map that isn't in play, drifted into)
                const was = gases.get(k), to = was ?? c;
                for (const [id, n] of Object.entries(c.parts)) {
                    const v = (was?.parts[id] ?? 0) + n;
                    if (v >= TRACE) to.parts[id] = v; else delete to.parts[id];
                }
                const gone = !Object.keys(to.parts).length;
                if (c.fallen) this._settleGas(c, gone);
                if (!was && !gone) gases.set(k, c);
                if (total(to.parts) > FULL) full.push(to);
            }
            for (const c of full) this._pushOut(c);
            this.world.airs++; // (last: what's asked of sight till then is as it was)
        },
        
        /** @private What's settling out of cloud c (its fallen: see above) comes down on its
            cell, if there's enough of it, or gone, the cloud's gone; but not where it wouldn't
            mix with what's there (on lava: it's lost). */
        _settleGas: function(c, gone) {
            const ml = total(c.fallen);
            if (ml < FALL && !gone) return;
            const {fallen} = c;
            delete c.fallen;
            if (Object.keys(this.mixAt(c.x, c.y) ?? {}).some(f => pkg.items.get(f)?.mixes === false)) return;
            if (ml >= LEAST && !this.pourAtProblem(c.x, c.y, {id:0, kind:pkg.liquids.LIQUID, count:ml, parts:fallen})) this.addToMix(c.x, c.y, fallen);
        },
        
        /*  A gust from way from (an index into hex.dirs) raises what lies loose and dry on the
            ground of the current map, if its kind blows (sand: see items.json5), at least
            BLOWN mm of it, where the wind gets at it: so much of its gas over it (Maynard,
            12-23: only for looks, so none of it's gone from there). */
        raiseDust: function(from) {
            const dir = pkg.hex.dirs[from];
            for (const t of [...this.gameMap.own(this.gameMap.terrain)]) {
                if (!t.mix || !this.isGroundRecord(t)) continue;
                const parts = Object.entries(t.mix), wet = parts.some(([id, ml]) => ml > 0 && !pkg.items.get(id)?.loose);
                if (wet || !this.isAiry(...this.step(t.x, t.y, ...dir))) continue;
                for (const [id, ml] of parts) {
                    const {blows} = pkg.items.get(id) ?? {};
                    if (blows && ml >= BLOWN * 1000 * AREA) this.addGas(t.x, t.y, blows.gas, blows.amount);
                }
            }
        },
        
        /*  A gust from way from (an index into hex.dirs) carries the clouds of the current map
            (see above): each straight downwind, CARRIED cells or till something's in the way,
            left all along it alike, but for what stays where it was. */
        blowGases: function(from) {
            const {gases} = this.world, [dx, dy] = pkg.hex.dirs[(from + 3) % 6], next = new Map(),
                add = (x, y, parts, share) => {
                    const k = this.key(x, y), d = next.get(k) ?? {x, y, parts:{}};
                    for (const [id, n] of Object.entries(parts)) d.parts[id] = (d.parts[id] ?? 0) + n * share;
                    next.set(k, d);
                    return d;
                };
            for (const c of [...this.gameMap.own(gases)]) {
                const way = [];
                for (let {x, y} = c; way.length < CARRIED;) {
                    [x, y] = this.step(x, y, dx, dy);
                    if (!this.isAiry(x, y)) break;
                    way.push([x, y]);
                }
                gases.delete(this.key(c.x, c.y));
                const d = add(c.x, c.y, c.parts, way.length ? STAYS : 1), each = (1 - STAYS) / CARRIED;
                if (c.fallen) d.fallen = c.fallen;
                // (Stopped short, the rest of it's piled up there)
                way.forEach(([x, y], i) => add(x, y, c.parts, i < way.length - 1 ? each : 1 - STAYS - i * each));
            }
            const full = [];
            for (const [k, c] of next) {
                const was = gases.get(k), to = was ?? c;
                if (was) for (const [id, n] of Object.entries(c.parts)) was.parts[id] = (was.parts[id] ?? 0) + n;
                gases.set(k, to);
                if (total(to.parts) > FULL) full.push(to);
            }
            for (const c of full) this._pushOut(c);
            this.world.airs++;
        },
        
        /*  The clouds over map m's cells, as plain data, for a save: [{x, y, parts, fallen}]. */
        gasesToObj: function(m) {
            return [...m.own(this.world.gases)].map(c => ({x:c.x, y:c.y, parts:{...c.parts}, ...c.fallen ? {fallen:{...c.fallen}} : {}}));
        },
        
        /*  Whether list is saved clouds (see gasesToObj). */
        isGasList: list => Array.isArray(list) && list.every(c => Number.isFinite(c?.x) && Number.isFinite(c.y) &&
            [c.parts, c.fallen ?? {}].every(o => isObj(o) && Object.values(o).every(n => Number.isFinite(n) && n >= 0))),
        
        /*  Loads saved clouds (see gasesToObj, isGasList) over map m's cells into world. */
        gasesFromObj: function(list, m, world) {
            for (const c of list) {
                if (!m.has(c.x, c.y)) continue;
                world.gases.set(this.key(c.x, c.y), {x:c.x, y:c.y, parts:{...c.parts}, ...c.fallen ? {fallen:{...c.fallen}} : {}});
            }
        }
    });
})(hc);
