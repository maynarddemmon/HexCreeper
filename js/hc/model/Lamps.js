/*  Lamps (a module included in Game; Maynard, 12-23: "the lantern item should consume oil"):
    an item that gives light (its kind's glow: see items.json5) and "burns" a fluid for it,
    {fluid (its id), rate (mL a turn), low (mL)}, held in it as a flask holds one (its
    inventory, "fluids"), and only that, so it's filled as a flask is (Fill, Pour into...).
    
    It's lit while it's worn, held or lying on the ground, and has any left, and then uses up
    rate of it each turn; packed away it isn't, and doesn't. With less than low left it
    flickers, and gives less light, reaching less far, the less there is, down to GUTTER of it
    as the last goes; with none it's dark. What's lit is worked out from where it is and what's
    in it: nothing about it is saved. Only for looks, so far, as all light is. */
(pkg => {
    'use strict';
    
    const {isObj, check:{nonNeg}} = pkg,
        GUTTER = 0.25,  // how bright one is as the last of what it burns goes, of its full
        NEAR = 0.55,    // ...and how far it reaches
        DREGS = 1e-6;   // less left than this is none, mL
    
    /*  An item kind's burns as the data has it, made usable; null for none, undefined if it
        doesn't make sense. */
    pkg.parseBurns = v => v === undefined || v === null ? null :
        isObj(v) && typeof v.fluid === 'string' && !!v.fluid && nonNeg(v.rate) && v.rate > 0 && nonNeg(v.low ?? 0) ?
            {fluid:v.fluid, rate:v.rate, low:v.low ?? 0} : undefined;
    
    pkg.Lamps = new JS.Module('Lamps', {
        /*  How much of what item it burns is left in it, mL (Infinity for one that burns
            nothing, whose light never goes out). */
        fuelIn: function(it) {
            const {burns} = this.itemKind(it);
            return burns ? this.liquidIn(it)?.parts[burns.fluid] ?? 0 : Infinity;
        },
        
        /*  The light item it gives off now, worn, held or lying there: its kind's glow (see
            items.json5), or for a lamp, that as it burns (see above: with flickers, whether it
            does); null for none. (One your pieces remember on the ground out of sight, as
            it was: see Items.rememberGround.) */
        itemGlow: function(it) {
            if (it.glowSeen !== undefined) return it.glowSeen;
            const {glow, burns, lit} = this.itemKind(it);
            // (A torch, dimmer as it burns out: see Lighting.js)
            if (glow && lit) return this.flameGlow(it, glow);
            if (!glow || !burns) return glow ?? null;
            const left = this.fuelIn(it);
            // (Nor one worn out: see Durability.js)
            if (left < DREGS || this.isBroken(it)) return null;
            if (left >= burns.low) return glow;
            const share = left / burns.low;
            return {
                ...glow, strength:glow.strength * (GUTTER + (1 - GUTTER) * share),
                radius:glow.radius * (NEAR + (1 - NEAR) * share), flickers:true
            };
        },
        
        /*  A turn's burning in the current map: each lamp its pieces wear or hold, or lying on
            its ground (see above). One of yours that's come to be low, or gone out, is
            logged. */
        burnLamps: function() {
            for (const p of this.mapPieces()) {
                for (const it of this.wornItems(p)) if (this.itemKind(it).burns) this._burn(it, p);
            }
            for (const g of this.gameMap.own(this.gameMap.ground)) {
                for (const it of g.inventory.items) {
                    if (!this.itemKind(it).burns || this.fuelIn(it) < DREGS) continue;
                    this.rememberGround(g);
                    this._burn(it);
                }
            }
        },
        
        /** @private Lamp it, piece p's if given, burns a turn's worth. */
        _burn: function(it, p = null) {
            const {fluid, rate, low} = this.itemKind(it).burns, was = this.fuelIn(it);
            if (was < DREGS || this.isBroken(it)) return;
            const liquid = this.liquidIn(it), left = was - Math.min(was, rate);
            if (left < DREGS) {
                delete liquid.parts[fluid];
            } else {
                liquid.parts[fluid] = left;
            }
            liquid.count = pkg.Parts.total(liquid.parts);
            if (!(liquid.count > DREGS)) it.inventory.items = it.inventory.items.filter(i => i !== liquid);
            if (p?.owner !== 'player') return;
            const kind = left < DREGS ? 'lamp-out' : was >= low && left < low ? 'lamp-low' : null;
            if (kind) this.logCombat({kind, a:this.whoOf(p), what:this.itemKind(it).name, fuel:pkg.items.get(fluid).name});
        }
    });
})(hc);
