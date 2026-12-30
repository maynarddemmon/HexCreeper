/*  Fire (a module included in Game; Maynard, 12-23): fire's a gas (see Gases.js: "fire", so
    many % of what's over a cell, how hot it is there), made by what's burning, and mostly gone
    in a turn; so what's on fire is what lies in fire, and nothing else is kept about it.
    
    What burns is what's made of something that does (its material's burns: environs.json5;
    a fluid's own: items.json5): {catches (0 to 1: how readily; 1, at a touch), heat (how hot
    it burns, 1 as wood does), smoke (how much it makes, 1 as wood does), share (a fluid: the
    least of the liquid it's in that it has to be: 0 if not given), keeps (whether it keeps
    itself alight: see below), leaves (what it may leave, burned: see below)}. That's anything organic,
    wood, cloth, leather, flesh and fungus, and oil, tar, fat and strong drink; not what's
    mostly water (honey, blood). On a cell it's what lies on the ground, a fixture (a door, a
    chest), and what's spilled there; not what a piece has on it, or what's in a chest (till
    it's burned away), nor a wall, yet.
    
    Each turn (see burnFires), where there's fire on a cell, all of that burns that it's hot
    enough for (see needsOf: from NEEDS % down, the more readily it catches), as long as there's
    air for it (not under LEAST_AIR % of the cell's: smoke or steam in the rest) and the cell
    isn't wet (see douse). So much of it goes, by how big it is (BURNS g a turn, for each g to
    the 2/3: a splinter lasts 10 turns or so, a wood scrap 30, a door 150), the faster the
    hotter: a stack, one by one, by chance; what wears (a bow, a shield), its durability; a
    fixture, its HP. That makes fire (see HEAT), the more the more there is: a few splinters
    smolder, a heap of wood scraps burns, and a door blazes; and smoke, and ash. What "keeps"
    (wood, cloth, rope, oil), once alight, stays just hot enough to burn till it's gone
    (Maynard, 12-23: the last of a broken table's wood was left), unless water, no air or a
    gust puts it out; the rest (leather, flesh, fungus) needs enough of a fire under it. What
    metal there is wears in it, more the hotter (Maynard: "metal will lose durability each turn
    it is in the fire"); stone, glass and the like don't. In one over MELTS %, as only lava is,
    what's worn to nothing has melted, and is gone, and of what stacks (coins, darts), one a
    turn.
    
    Wood may leave charcoal (Maynard, 12-28: "a chance to be left behind in any wood fire"):
    what's burned through leaves its leaves' item, by its chance (%) for each kg of it, or part
    of one, less for what's under a scrap's SCRAP g. In a fire that goes on, it burns too.
    
    A strong fire (over STRONG %) sets light to what's next to it, by chance, the hotter and
    the more readily it catches the likelier.
    
    Lava's fire too (Maynard: "Lava should count as fire as well"; a fluid's "fire", %, where
    it covers its cell): what lies on it burns and wears as in a fire that hot, and beside
    either it's as hot, for as much (see Heat.js). It's a hotter one than anything burning
    makes, 150%, and it sets light to what lies or stands next to it too (Maynard: "Yes, that
    means corpses and items dropped near lava will get destroyed, but that makes sense"). So
    what would have burned long before you came isn't there when a map's made (see
    clearBurnt). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {isObj, check:{nonNeg}, TERRAIN_CELL_AREA:AREA} = pkg,
        PER_MM = AREA * 1000,
        FULL = 100,
        FIRE = 'fire', SMOKE = 'smoke', ASH = 'ash',
        LEAST = 2,          // less fire than this does nothing, %
        NEEDS = 40,         // how hot it has to be for what hardly catches to burn, %
        LIT = 20,           // ...and how much past what it needs what's set light to starts at
        KEPT = 9,           // ...and what keeps itself alight stays at, as if lit by a fire so hot, %
        DRIED = 0.5,        // how readily food left on the fire too long catches, at least
        STRONG = 60,        // over this hot, it sets light to what's next to it, %
        MELTS = 120,        // how hot it has to be for metal to melt, %
        LEAST_AIR = 25,     // less air than this (but for the fire), and it goes out, %
        BURNS = 0.15,       // how much burns a turn: this many g for each g of it to the 2/3
        HEAT = 8,           // how hot that makes it: this many % for each root of a g a turn
        SMOKES = 0.15,      // ...and how much smoke, % a g
        ASHES = 0.03,       // ...and ash, mL a g
        FLUID_BURNS = 60,   // how much of a fluid that covers its cell burns a turn, mL
        SCRAP = 100,        // (see leaves, above)
        PER_HP = 1000,      // what a fixture weighs for each of its HP, g
        WEARS = 1,          // how much durability metal loses a turn in the hottest
        BOILS = 5,          // how much water a turn's fire boils off its cell, mL for each %
        COOLS = 0.25,       // ...and how much of the fire that takes, % a mL
        WET = 500 * AREA;   // with so much water on its cell, nothing there burns, mL
    
    /*  A thing's burns as the data has it (see above), made usable; null for none, undefined
        if it doesn't make sense. */
    pkg.parseBurnable = v => {
        if (v === undefined || v === null) return null;
        const {catches, heat = 1, smoke = 1, share = 0, keeps = false, leaves = null} = isObj(v) ? v : {};
        return nonNeg(catches) && catches > 0 && catches <= 1 && nonNeg(heat) && nonNeg(smoke) && nonNeg(share) && share <= 1 &&
            typeof keeps === 'boolean' && (leaves === null || isObj(leaves) && typeof leaves.kind === 'string' && nonNeg(leaves.chance)) ?
            {catches, heat, smoke, share, keeps, leaves:leaves && {kind:leaves.kind, chance:leaves.chance}} : undefined;
    };
    
    pkg.Fires = new JS.Module('Fires', {
        /*  How hot a fire is on cell (x, y), % (0 for none): the fire over it, or what there is
            under it (lava: see above), not up on a bridge. */
        fireOn: function(x, y) {
            let hot = this.gasAt(x, y)?.[FIRE] ?? 0;
            const mix = this.terrainAt(x, y)?.mix;
            if (mix && !this.isWall(x, y) && !this.rampAt(x, y)) {
                for (const id of Object.keys(mix)) {
                    const kind = pkg.items.get(id);
                    if (kind?.fire) hot = Math.max(hot, kind.fire * Math.min(1, mix[id] / PER_MM / (kind.spill?.full ?? 1)));
                }
            }
            return hot;
        },
        
        /*  How hot it has to be for what burns so (see above) to burn, %. */
        needsOf: burns => NEEDS * (1 - burns.catches),
        
        /*  What could burn on cell (x, y): [{burns, g (how much of it burns a turn, before how
            hot it is), of ('item', 'fixture' or 'fluid'), it (the item, fixture or fluid's id),
            whole (how much there is of it, or of each: g)}], none if it's wet. */
        fuelOn: function(x, y) {
            const out = [], mix = this.terrainAt(x, y)?.mix ?? {},
                liquid = Object.entries(mix).filter(([id, ml]) => ml > 0 && !pkg.items.get(id)?.loose),
                all = liquid.reduce((n, [, ml]) => n + ml, 0);
            for (const [id, ml] of liquid) {
                const kind = pkg.items.get(id), burns = kind?.combusts;
                if (burns && ml / all >= burns.share && ml >= 1) {
                    out.push({burns, g:Math.min(ml, FLUID_BURNS * AREA * Math.min(1, ml / PER_MM / (kind.spill?.full ?? 1) * 4)), of:'fluid', it:id, whole:ml});
                }
            }
            if (this.waterOn(x, y) >= WET && !this.isWall(x, y) && !this.rampAt(x, y)) return out;
            const rate = g => BURNS * g ** (2 / 3);
            for (const it of this.gameMap.ground.get(this.key(x, y))?.inventory.items ?? []) {
                const kind = this.itemKind(it);
                let burns = pkg.solids.getMaterial(kind.material)?.burns;
                // (On the fire to cook, it's no fuel; left too long, dried out, it is: Maynard,
                // 12-23, see Cooking.js)
                if (it.cooking && it.cooking.state !== 'over') continue;
                if (burns && it.cooking) burns = {...burns, catches:Math.max(DRIED, burns.catches)};
                if (burns && !kind.fluid && kind.weight > 0) out.push({burns, g:rate(kind.weight) * it.count, of:'item', it, whole:kind.weight});
            }
            const f = this.gameMap.fixtures.get(this.key(x, y)), kind = f && this.fixtureType(f), burns = kind?.material?.burns;
            // (One with no HP only if it goes of itself: a spent puffball)
            if (burns && (kind.hp || kind.decay)) {
                const whole = (kind.hp ?? 2) * PER_HP;
                out.push({burns, g:rate(whole), of:'fixture', it:f, whole});
            }
            return out;
        },
        
        /*  How much there is on cell (x, y) of what puts a fire out (what boils away, and
            doesn't burn: water), mL; none with oil on it, which burns on top. */
        waterOn: function(x, y) {
            let ml = 0;
            for (const [id, v] of Object.entries(this.terrainAt(x, y)?.mix ?? {})) {
                const kind = pkg.items.get(id);
                if (!(v > 0) || !kind || kind.loose || kind.fire) continue;
                if (kind.combusts && !kind.combusts.share) return 0;
                if (kind.boils) ml += v;
            }
            return ml;
        },
        
        /*  Sets light to cell (x, y): fire enough over it for burns (see needsOf) to go on, if
            there isn't, the more the hotter what lit it is, hot %. */
        kindle: function(x, y, burns, hot = STRONG) {
            const n = this.needsOf(burns) + LIT * hot / STRONG - (this.gasAt(x, y)?.[FIRE] ?? 0);
            if (n > 0) this.addGas(x, y, FIRE, n, true);
        },
        
        /*  Water on cell (x, y) and the fire over it: as much as it can boils away, taking the
            fire with it (see above). */
        douse: function(x, y) {
            const c = this.world.gases.get(this.key(x, y)), hot = c?.parts[FIRE] ?? 0;
            if (!(hot > 0)) return;
            const wet = this.waterOn(x, y);
            if (!(wet > 0)) return;
            const ml = Math.min(wet, BOILS * hot * AREA), left = hot - ml * COOLS / AREA,
                boils = id => !!pkg.items.get(id)?.boils && !pkg.items.get(id).combusts, taken = this.takeFluids(x, y, ml, boils);
            if (left > LEAST) c.parts[FIRE] = left; else delete c.parts[FIRE];
            this.boilAway(x, y, Object.entries(taken).map(([id, v]) => {
                const {gas, ml:per} = pkg.items.get(id).boils;
                return [gas, v / per / AREA];
            }));
        },
        
        /*  A turn of what's burning in the current map (see above), from how hot it is now.
            Returns the fire and smoke it makes, [[x, y, gas id, %]], and what's to be set light
            to, or kept alight, [[x, y, burns, by how hot a fire]], for once what's in the air
            has stirred: {made, lit}. */
        burnFires: function() {
            const m = this.gameMap, made = [], lit = [], at = new Map();
            for (const c of m.own(this.world.gases)) if (c.parts[FIRE] > 0) at.set(this.key(c.x, c.y), c);
            for (const g of m.own(m.ground)) {
                const k = this.key(g.x, g.y);
                if (!at.has(k) && g.inventory.items.length && this.fireOn(g.x, g.y) > 0) at.set(k, g);
            }
            for (const [k, {x, y}] of at) {
                this.douse(x, y);
                const c = this.world.gases.get(k), own = c?.parts[FIRE] ?? 0;
                // (No air for it)
                if (own > 0 && this.breathableAt(x, y) < LEAST_AIR) {
                    delete c.parts[FIRE];
                    continue;
                }
                const hot = this.fireOn(x, y);
                if (hot < LEAST) continue;
                this._burnCell(x, y, hot, made);
                if (this.over) break;
                // (What keeps itself alight, hot enough for all of it that's left)
                const kept = this.fuelOn(x, y).filter(({burns}) => burns.keeps && hot >= this.needsOf(burns))
                    .reduce((most, {burns}) => !most || burns.catches < most.catches ? burns : most, null);
                if (kept) lit.push([x, y, kept, KEPT]);
                if (own > STRONG) for (const [nx, ny] of this.neighbors(x, y)) this._maybeLight(nx, ny, own, lit);
            }
            // (By a burning torch lying on it: see Lighting.js)
            this.flamesLie(lit);
            // (By lava: what lies on the ground beside it, and fixtures)
            for (const {x, y} of [...m.own(m.ground)].filter(g => g.inventory.items.length).concat(this.fixturesToTick().burnable)) {
                if (this.fireOn(x, y) > STRONG) continue;
                const hot = this.lavaBeside(x, y);
                if (hot > STRONG) this._maybeLight(x, y, hot, lit);
            }
            return {made, lit};
        },
        
        /*  How hot the hottest there is under a cell next to (x, y) is (lava: see fireOn), %. */
        lavaBeside: function(x, y) {
            let hot = 0;
            for (const [nx, ny] of this.neighbors(x, y)) {
                for (const id of Object.keys(this.terrainAt(nx, ny)?.mix ?? {})) {
                    if (pkg.items.get(id)?.fire) hot = Math.max(hot, this.fireOn(nx, ny));
                }
            }
            return hot;
        },
        
        /** @private Cell (x, y), next to a fire so hot, may be set light to (see above): onto
            lit. */
        _maybeLight: function(x, y, hot, lit) {
            const there = this.gasAt(x, y)?.[FIRE] ?? 0,
                next = this.isWall(x, y) ? [] : this.fuelOn(x, y).filter(({burns}) => there < this.needsOf(burns)),
                best = next.reduce((most, {burns}) => !most || burns.catches > most.catches ? burns : most, null);
            if (best && this.combatRoll() < best.catches * (Math.min(FULL, hot) - STRONG) / (FULL - STRONG)) lit.push([x, y, best, hot]);
        },
        
        /*  Map m has just been made: what stands by its lava and burns would have, long ago: a
            chest, or what else holds things, is put on the nearest open ground that isn't by it;
            the rest isn't there. */
        clearBurnt: function(m) {
            const hot = ({x, y}) => Math.max(this.fireOn(x, y), this.lavaBeside(x, y)) > STRONG;
            for (const f of [...m.own(m.fixtures)]) {
                const kind = this.fixtureType(f);
                if (!kind.material?.burns || !hot(f)) continue;
                const to = !kind.inventory ? null : pkg.hex.disk(f.x, f.y, 6).filter(c => m.has(c.x, c.y) && this.isOpen(c.x, c.y) &&
                    !this.world.fixtures.has(this.key(c.x, c.y)) && !this.groundAt(c.x, c.y)?.inventory.items.length &&
                    !this.surfaceAt(c.x, c.y)?.noJump && !hot(c)).sort((a, b) => pkg.hexDist(a, f) - pkg.hexDist(b, f))[0];
                m.fixtures.delete(this.key(f.x, f.y));
                if (!to) continue;
                f.x = to.x;
                f.y = to.y;
                m.fixtures.set(this.key(f.x, f.y), f);
            }
        },
        
        /** @private What there is on cell (x, y), in a fire so hot, burns a turn's worth, and
            wears; what it makes onto made. */
        _burnCell: function(x, y, hot, made) {
            this.cookOn(x, y, hot); // (see Cooking.js)
            const k = this.key(x, y), faster = 0.5 + hot / FULL,
                burning = this.fuelOn(x, y).filter(({burns}) => hot >= this.needsOf(burns)),
                // (A whole number of them, by chance)
                some = n => Math.floor(n) + (this.combatRoll() < n % 1 ? 1 : 0);
            let heat = 0, smoke = 0, ash = 0;
            for (const {burns, g, of, it, whole} of burning) {
                const gone = g * faster;
                heat += gone * burns.heat;
                smoke += gone * burns.smoke;
                ash += of === 'fluid' ? 0 : gone;
                if (of === 'fluid') {
                    this.takeFluids(x, y, gone, id => id === it);
                } else if (of === 'item') {
                    const each = gone / it.count / whole;
                    if (this.isDurable(it)) {
                        const left = this.durabilityOf(it) - some(FULL * each);
                        if (left > 0) this.setDurability(it, left); else this._burnUp(x, y, it, 1);
                    } else {
                        let n = 0;
                        for (let i = 0; i < it.count; i++) if (this.combatRoll() < each) n++;
                        if (n) this._burnUp(x, y, it, n);
                    }
                } else {
                    const lost = some(gone / PER_HP);
                    if (lost > 0) this._charFixture(it, lost);
                }
            }
            // (Metal, in it)
            for (const it of [...this.gameMap.ground.get(k)?.inventory.items ?? []]) {
                // (Nor a pot on it, to cook in: see Recipes.js)
                if (!pkg.solids.getMaterial(this.itemKind(it).material)?.metal || it.cooking) continue;
                // (What stacks, coins above all: one of it a turn, melted, only in so hot a fire:
                // Maynard, 12-23)
                if (!this.isDurable(it)) {
                    if (hot >= MELTS) this._burnUp(x, y, it, 1, 'fx-melted');
                    continue;
                }
                const lost = some(WEARS * hot / FULL);
                if (!lost) continue;
                const left = this.durabilityOf(it) - lost;
                if (left > 0 || hot < MELTS) this.setDurability(it, left); else this._burnUp(x, y, it, 1, 'fx-melted');
            }
            if (smoke > 0) made.push([x, y, SMOKE, SMOKES * smoke]);
            if (heat > 0) made.push([x, y, FIRE, HEAT * Math.sqrt(heat)]);
            if (ash > 0) {
                const c = this.world.gases.get(k);
                if (c) (c.fallen ??= {})[ASH] = (c.fallen[ASH] ?? 0) + ASHES * ash;
            }
        },
        
        /** @private n of item it, on the ground of (x, y), are burned up (or as text says):
            what was in it is left there; of a corpse, its bones. */
        _burnUp: function(x, y, it, n, text = 'fx-burnt') {
            const ground = this.groundAt(x, y, true), kind = this.itemKind(it), into = pkg.items.get(kind.decay?.into);
            if (kind.category === 'remains' && into && !into.fluid) {
                this.decayItem(it, kind.decay);
                return;
            }
            const label = this.itemLabel(it, 1), all = n >= it.count;
            this.takeOut(ground, it, Math.min(n, it.count));
            const contents = (it.inventory?.items ?? []).flatMap(q => this.itemKind(q).innate ? q.inventory?.items ?? [] : [q]);
            for (const q of contents) {
                this.unequip(q);
                if (this.isLiquid(q)) this.addToMix(x, y, q.parts); else this.addItem(this.groundAt(x, y, true), q, true);
            }
            if (text === 'fx-burnt') this._leaveChar(x, y, kind.material, kind.weight, Math.min(n, it.count));
            this.tidyGround(x, y);
            if (all && this.inSight(x, y)) this.fx(x, y, i18n(text, label), '--place-ink', {});
        },
        
        /** @private N things of material, of g grams each, have burned through on cell (x, y): what
            they leave there (see above). */
        _leaveChar: function(x, y, material, g, n = 1) {
            const leaves = pkg.solids.getMaterial(material)?.burns?.leaves;
            if (!leaves || !pkg.items.get(leaves.kind)) return;
            let left = 0;
            for (let i = n * Math.max(1, Math.ceil(g / 1000)); i > 0; i--) {
                if (this.combatRoll() * FULL < leaves.chance * Math.min(1, g / SCRAP)) left++;
            }
            if (left) this.addItem(this.groundAt(x, y, true), this.makeItem(leaves.kind, left), true);
        },
        
        /** @private Fixture f loses n HP to fire: burned through, it's gone for good, what was
            in it on the ground. */
        _charFixture: function(f, n) {
            this.rememberFixture(f.x, f.y);
            const left = (f.hp ?? n) - n;
            if (left > 0) {
                f.hp = left;
                return;
            }
            const {name, composition, hp} = this.fixtureType(f), {x, y} = f;
            this.removeFixture(f, null);
            this._leaveChar(x, y, composition, (hp ?? 1) * PER_HP);
            this.world.changed();
            if (this.inSight(x, y)) this.fx(x, y, i18n('fx-burnt', name), '--place-ink', {});
        },
        
        /*  Piece p has just stepped or landed where it is, in a fire: half what a turn in it does
            (see Gases.gasHarm). */
        burnStep: function(p) {
            const n = this.pieces.has(p.id) && !this.over ? this.gasAt(p.x, p.y)?.[FIRE] ?? 0 : 0,
                gas = pkg.gases.get(FIRE), hurts = n > 0 ? this.gasHarm(gas, n) : null;
            if (!hurts) return;
            const harm = this.harmParts(p, [{...hurts, scale:hurts.scale / 2}]);
            if (!(harm.total > 0)) return;
            this.logCombat({kind:'gas', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100, gas:gas.name});
            this.dealHarm(p, harm, {bleeds:false});
        }
    });
})(hc);
