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

    const {Subtypes, isObj, WOUND_POISON} = pkg,
        {isText} = Subtypes,

        TRACE = 0.05,   // a cloud thinner than this is gone

        isShare = v => Number.isFinite(v) && v >= 0 && v <= 1;

    /*  The kinds of gas: {id:{name, description, color, heals, hurts, woundType, fade,
        spread}}: color, how it's drawn (any CSS color; see RenderTerrain.drawTerrain);
        heals and hurts, HP a turn to each piece in it (0 if not given), what it hurts a
        wound of woundType (poison if not given: see Vitals.js, Wounds); fade and spread,
        the shares of it a turn that are gone and that drift to the cells round it (0.1
        and 0.2 if not given). */
    pkg.gases = new Subtypes('gas', e => {
        const own = {
            color:e.color, heals:e.heals ?? 0, hurts:e.hurts ?? 0, woundType:e.woundType || WOUND_POISON,
            fade:e.fade ?? 0.1, spread:e.spread ?? 0.2
        };
        return isText(e.color) && !!own.color && isText(e.woundType) &&
            [own.heals, own.hurts].every(v => Number.isFinite(v) && v >= 0) &&
            isShare(own.fade) && isShare(own.spread) ? own : null;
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

        /*  Whether a gas that hurts is thick enough over cell (x, y) to (see above). */
        isGasHarm: function(x, y) {
            const parts = this.gasAt(x, y);
            return !!parts && Object.entries(parts).some(([id, n]) => n >= 1 && pkg.gases.get(id)?.hurts > 0);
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
                    if (gas.heals > 0 && this.isHurt(p)) used = this.heal(p, gas.heals) > 0 || used;
                    if (gas.hurts > 0) {
                        this.logCombat({kind:'gas', d:this.whoOf(p), dmg:gas.hurts, gas:gas.name});
                        this.fx(p.x, p.y, `-${gas.hurts}`, '--dmg');
                        this.damage(p, gas.hurts, null, null, {type:gas.woundType});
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
