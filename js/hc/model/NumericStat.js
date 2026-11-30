/*  A piece's vitals' stats (HP, thirst, hunger and fatigue: see Vitals.js), and what
    changes their max for a while.
    
    A NumericStat is a value, kept between its min and its effective max, with a lower
    and an upper between them (where it's low, or high: see level), all in hundredths of
    a point (VITAL_UNIT). Its bounds (min, lower, upper and baseMax) are its piece's
    rules', set by setBounds (see Vitals.syncVitals): stored, since they're read far more
    often than they change. Its effective max is its baseMax with what its modifiers add
    (a wound below 0, a blessing above), never below its min; its lower and upper stay
    pegged to its baseMax. The value never goes above the effective max: when the max
    comes down, so does the value, but when it goes up again, the value stays (it has to
    be healed, eaten or rested back).
    
    An AbsoluteMaxModifier is {type, value, description}: what it adds to the max (in
    hundredths: below 0 takes away), why (in words, its own: "Your arm has been slashed to
    the bone."), and its type, which picks its class (see register): a subclass can count
    down (tick), or be unique (a stat has only one of its type: one added is merged into
    the one there, as weariness builds up). They're saved with the value (toData); the
    bounds aren't, being the rules'. */
(pkg => {
    'use strict';
    
    const {isObj} = pkg,
        {min:mathMin, max:mathMax} = Math,
        
        // type -> its AbsoluteMaxModifier class (see register)
        MODIFIER_CLASSES = new Map(),
        
        AbsoluteMaxModifier = pkg.AbsoluteMaxModifier = new JS.Class('AbsoluteMaxModifier', {
            // Class Methods and Attributes ////////////////////////////////////
            extend: {
                /*  Modifiers of type are made as klass (a subclass). */
                register: (type, klass) => {MODIFIER_CLASSES.set(type, klass);},
                
                /*  A modifier from data ({type, value, description}, and what its class keeps:
                    see toData), of its type's class. */
                fromData: data => new (MODIFIER_CLASSES.get(data.type) ?? AbsoluteMaxModifier)(data),
                
                /*  Whether data is a modifier as saved. */
                isData: data => isObj(data) && typeof data.type === 'string' && Number.isFinite(data.value) &&
                    typeof data.description === 'string'
            },
            
            
            // Life Cycle //////////////////////////////////////////////////////
            initialize: function({type, value, description = ''}) {
                this.type = type;
                this.value = value;
                this.description = description;
            },
            
            
            // Methods /////////////////////////////////////////////////////////
            /*  Whether a stat has only one of its type (see NumericStat.addModifier). */
            isUnique: () => false,
            
            /*  One of its type, other, is added to a stat that has it (if it's unique): it
                takes other's value on top of its own. */
            merge: function(other) {
                this.value += other.value;
            },
            
            /*  A turn has gone by, for stat: whether it stays (see NumericStat.tick). A
                countdown changes its value here. */
            tick: function(_stat) {return true;},
            
            /*  It as data, to save (see fromData). */
            toData: function() {
                return {type:this.type, value:this.value, description:this.description};
            }
        });
    
    pkg.NumericStat = new JS.Class('NumericStat', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            /*  A stat from data (see toData): its bounds aren't known till they're set. */
            fromData: data => new pkg.NumericStat(data),
            
            /*  Whether data is a stat as saved. */
            isData: data => isObj(data) && Number.isFinite(data.value) && Array.isArray(data.modifiers) &&
                data.modifiers.every(AbsoluteMaxModifier.isData)
        },
        
        
        // Life Cycle //////////////////////////////////////////////////////////
        /*  A stat at value (0 if not given) with modifiers (modifiers or their data), and
            bounds if given ({min, lower, upper, max}: see setBounds); until they're set it's
            unbounded (the value as given). */
        initialize: function({value = 0, modifiers = [], bounds = null} = {}) {
            this.min = -Infinity;
            this.lower = -Infinity;
            this.upper = Infinity;
            this.baseMax = Infinity;
            this.effectiveMax = Infinity;
            this.modifiers = modifiers.map(m => m instanceof AbsoluteMaxModifier ? m : AbsoluteMaxModifier.fromData(m));
            this.value = value;
            if (bounds) this.setBounds(bounds);
        },
        
        
        // Accessors ///////////////////////////////////////////////////////////
        /*  Sets its bounds (from its piece's rules): {min, lower, upper, max}, max being its
            baseMax, each at least the one before. The value comes down to the effective max
            if it's above it. */
        setBounds: function({min, lower, upper, max}) {
            this.min = min;
            this.lower = mathMax(min, lower);
            this.upper = mathMax(this.lower, upper);
            this.baseMax = mathMax(this.upper, max);
            this._updateMax();
        },
        
        /*  Sets its value, kept between its min and effective max. Returns whether it
            changed. */
        setValue: function(v) {
            const was = this.value;
            this.value = mathMin(this.effectiveMax, mathMax(this.min, v));
            return this.value !== was;
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Its value changes by adj, as far as its bounds let it. Returns by how much it
            did. */
        adjValue: function(adj) {
            const was = this.value;
            this.setValue(was + adj);
            return this.value - was;
        },
        
        /*  Whether it's at its effective max. */
        isFull: function() {return this.value >= this.effectiveMax;},
        
        /*  Whether it's at (or below) its min. */
        isEmpty: function() {return this.value <= this.min;},
        
        /*  How full it is, of its effective max, from 0 to 1. */
        fraction: function() {
            const max = this.effectiveMax;
            return max > 0 ? mathMax(0, mathMin(1, this.value / max)) : 0;
        },
        
        /*  Where its value is: 'min' (at its min), 'low' (at or below its lower), 'high'
            (above its upper) or 'mid'. */
        level: function() {
            const v = this.value;
            return v <= this.min ? 'min' : v <= this.lower ? 'low' : v > this.upper ? 'high' : 'mid';
        },
        
        /*  Its modifier of type, if it has one. */
        findModifier: function(type) {return this.modifiers.find(m => m.type === type);},
        
        /*  Adds modifier (an AbsoluteMaxModifier, or its data): merged into the one of its
            type already there if it's unique (and gone if that comes to 0). Returns the
            one it has now (or null, if it's gone). */
        addModifier: function(modifier) {
            const mod = modifier instanceof AbsoluteMaxModifier ? modifier : AbsoluteMaxModifier.fromData(modifier),
                there = mod.isUnique() ? this.findModifier(mod.type) : null;
            let retval = mod;
            if (there) {
                there.merge(mod);
                retval = there;
                if (!there.value) {
                    this.modifiers.splice(this.modifiers.indexOf(there), 1);
                    retval = null;
                }
            } else {
                this.modifiers.push(mod);
            }
            this._updateMax();
            return retval;
        },
        
        /*  Takes modifier off. Returns whether it had it. */
        removeModifier: function(modifier) {
            const i = this.modifiers.indexOf(modifier);
            if (i >= 0) {
                this.modifiers.splice(i, 1);
                this._updateMax();
            }
            return i >= 0;
        },
        
        /*  A turn has gone by: each modifier ticks (see AbsoluteMaxModifier.tick), and those
            that don't stay go. */
        tick: function() {
            if (this.modifiers.length) {
                this.modifiers = this.modifiers.filter(m => m.tick(this));
                this._updateMax();
            }
        },
        
        /*  A copy (its bounds too). */
        clone: function() {
            const copy = pkg.NumericStat.fromData(this.toData());
            copy.setBounds({min:this.min, lower:this.lower, upper:this.upper, max:this.baseMax});
            copy.value = this.value;
            return copy;
        },
        
        /*  It as data, to save: its value and modifiers (its bounds are its rules'). */
        toData: function() {
            return {value:this.value, modifiers:this.modifiers.map(m => m.toData())};
        },
        
        /** @private Works out its effective max (its baseMax with what its modifiers add, no
            less than its min), its value kept between its min and it. */
        _updateMax: function() {
            this.effectiveMax = mathMax(this.min, this.baseMax + this.modifiers.reduce((n, m) => n + m.value, 0));
            this.value = mathMin(this.effectiveMax, mathMax(this.min, this.value));
        }
    });
})(hc);
