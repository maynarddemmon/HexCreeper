/*  Gases (a module included in Game): what hangs in the air over a cell, a cloud of it,
    each kind (data/environs.json5's "gases") so much there: its density, in units. A
    puffball fungus releases spores when it's hit (see Fixtures.js, spores; Fixtures.
    damageFixture), the harder the more.

    Each turn, in the maps in play (see gasStep): every piece on a cell where a gas is at
    least 1 dense (thick enough to do anything) is healed (if it's hurt) or hurt by that
    kind's heals or hurts, each time spending 1 of it there; then each cell's cloud gives
    its kind's spread (a share) to the open cells round it, shared among them (not into a
    wall, nor past a map's edge), and loses its fade (a share) to nothing, all from where
    things stood at the start of the step; what's left thinner than TRACE is gone. So a
    denser cloud (a harder hit) heals or hurts for longer, and spreads further.

    The clouds (World.gases: key -> {x, y, parts:{gas id:density}}) are saved with their
    maps. A harmful one (a gas that hurts, at least 1 dense) counts as harm to your
    pieces' routes (see Fixtures.isHarm). */
(pkg => {
    'use strict';
    
    const {Subtypes, isObj} = pkg,
        
        TRACE = 0.05,   // a cloud thinner than this is gone
        
        isShare = v => Number.isFinite(v) && v >= 0 && v <= 1,
        isPoints = v => Number.isFinite(v) && v >= 0;
    
    /*  The kinds of gas: {id:{name, description, color, heals, hurts, fade, spread}}:
        color, how it's drawn (any CSS color; see RenderTerrain.drawTerrain); heals, HP a
        turn to each piece in it (0 if not given; a heals map by damage type: see
        Vitals.healMap), hurts, what it does to each piece in it a turn by damage type
        (amounts: points, [min, max], "crit" and a save, as any harm: see Harms.js; null if
        nothing), less its resistance; fade and spread,
        the shares of it a turn that are gone and that drift to the cells round it (0.1
        and 0.2 if not given). */
    pkg.gases = new Subtypes('gas', (e, id, at = pkg.check.problems()) => {
        const own = {
            color:e.color, heals:e.heals ?? 0, hurts:e.hurts ?? null, fade:e.fade ?? 0.1, spread:e.spread ?? 0.2
        };
        // (Each that's wrong, why: see Check.js)
        return at.all(e, [
            ['color', pkg.check.text],
            ['heals', pkg.Damage.isMap(own.heals, isPoints, {number:true}), 'should be HP, or {damage type:HP}'],
            ['hurts', own.hurts === null || pkg.Damage.isHarm(own.hurts), 'should be ' + pkg.Damage.isHarm.says],
            ['fade', isShare(own.fade), 'should be a number from 0 to 1'],
            ['spread', isShare(own.spread), 'should be a number from 0 to 1']
        ]) ? own : null;
    });
    
    pkg.Gases = new JS.Module('Gases', {
        /*  Whether gas can be over cell (x, y): one that's made (see GameMap.isMade), and
            not a wall (open ground, a column or a hole, whatever stands on it). */
        isAiry: function(x, y) {
            const m = this.mapAt(x, y);
            return !!m?.isMade(x, y) && m.classOf(this.terrainAt(x, y)) !== 'wall';
        },
        
        /*  The gases over cell (x, y), {gas id:density}, or null if none. */
        gasAt: function(x, y) {return this.world.gases.get(this.key(x, y))?.parts ?? null;},
        
        /*  Puts amount of gas id in the air over cell (x, y), if it can be there (see
            isAiry). */
        addGas: function(x, y, id, amount) {
            if (!(amount > 0) || !pkg.gases.get(id) || !this.isAiry(x, y)) return;
            const k = this.key(x, y),
                gases = this.world.gases,
                c = gases.get(k) ?? {x, y, parts:{}};
            c.parts[id] = (c.parts[id] ?? 0) + amount;
            gases.set(k, c);
        },
        
        /*  Releases amount of gas id round cell (x, y): shared between it and the cells round
            it that gas can be over (see isAiry). */
        releaseGas: function(x, y, id, amount) {
            const cells = [[x, y], ...this.neighbors(x, y)].filter(([cx, cy]) => this.isAiry(cx, cy));
            for (const [cx, cy] of cells) this.addGas(cx, cy, id, amount / cells.length);
        },
        
        /*  Whether gas (a kind of gas) hurts (see above). */
        gasHurts: gas => !!gas?.hurts && Object.values(gas.hurts).some(v => pkg.Damage.amountOf(v).max > 0),
        
        /*  Whether a gas that hurts is thick enough over cell (x, y) to (see above). */
        isGasHarm: function(x, y) {
            const parts = this.gasAt(x, y);
            return !!parts && Object.entries(parts).some(([id, n]) => n >= 1 && this.gasHurts(pkg.gases.get(id)));
        },
        
        /*  A turn of the clouds in the maps in play, live (see above). */
        gasStep: function(live) {
            const gases = this.world.gases;
            if (!gases.size) return;
            const mine = [...gases].filter(([, c]) => live.some(m => m.has(c.x, c.y)));
            // What they do to the pieces in them
            for (const [k, c] of mine) {
                const p = this.pieces.get(this.world.board.get(k));
                if (!p) continue;
                for (const [id, n] of Object.entries(c.parts)) {
                    const gas = pkg.gases.get(id);
                    if (!gas || n < 1 || !this.pieces.has(p.id)) continue;
                    let used = false;
                    if (gas.heals && this.isHurt(p)) used = this.healMap(p, gas.heals) > 0 || used;
                    if (this.gasHurts(gas)) {
                        // (Less its resistance, or none if it's immune: see Harms.harmParts)
                        // (Too little to matter: nothing shown or logged)
                        const harm = this.harmParts(p, gas.hurts);
                        if (!harm.slight) {
                            this.logCombat({kind:'gas', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100, gas:gas.name});
                            if (!(harm.total > 0)) this.fx(p.x, p.y, '0', '--miss', {});
                        }
                        this.dealHarm(p, harm);
                        used = true;
                    }
                    if (used) c.parts[id] = n - 1;
                    if (this.over) return;
                }
            }
            // Drifting and fading, from where things stood
            const next = new Map();
            for (const [k, c] of mine) {
                const open = this.neighbors(c.x, c.y).filter(([x, y]) => this.isAiry(x, y));
                for (const [id, n] of Object.entries(c.parts)) {
                    const gas = pkg.gases.get(id);
                    if (!gas || !(n > 0)) continue;
                    const spread = open.length ? n * gas.spread : 0,
                        stays = n - spread - n * gas.fade,
                        add = (x, y, key, v) => {
                            const d = next.get(key) ?? {x, y, parts:{}};
                            d.parts[id] = (d.parts[id] ?? 0) + v;
                            next.set(key, d);
                        };
                    if (stays > 0) add(c.x, c.y, k, stays);
                    for (const [x, y] of open) add(x, y, this.key(x, y), spread / open.length);
                }
                gases.delete(k);
            }
            for (const [k, c] of next) {
                const was = gases.get(k);
                for (const [id, n] of Object.entries(c.parts)) {
                    const v = (was?.parts[id] ?? 0) + n;
                    if (v >= TRACE) (was ?? c).parts[id] = v; else delete (was ?? c).parts[id];
                }
                if (!was && Object.keys(c.parts).length) gases.set(k, c);
            }
        },
        
        /*  The clouds over map m's cells, as plain data, for a save: [{x, y, parts}]. */
        gasesToObj: function(m) {return [...m.own(this.world.gases)].map(c => ({x:c.x, y:c.y, parts:{...c.parts}}));},
        
        /*  Whether list is saved clouds (see gasesToObj). */
        isGasList: list => Array.isArray(list) && list.every(c => Number.isFinite(c?.x) && Number.isFinite(c.y) &&
            isObj(c.parts) && Object.values(c.parts).every(n => Number.isFinite(n) && n > 0)),
        
        /*  Loads saved clouds (see gasesToObj, isGasList) over map m's cells into world. */
        gasesFromObj: function(list, m, world) {
            for (const c of list) {
                if (m.has(c.x, c.y)) world.gases.set(this.key(c.x, c.y), {x:c.x, y:c.y, parts:{...c.parts}});
            }
        }
    });
})(hc);
