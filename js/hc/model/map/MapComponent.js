/*  A part of what makes a map: its tile generator, its spawn generator (Generators.js) or
    its enemy AI (EnemyAI.js). A map names one of each by type, and gives values for that
    type's attrs (see Maps.js).
    
    A component belongs to one game, and the game calls it at set points (its base class's
    methods). Anything else it keeps is its own, saved with the game (exportState /
    importState). Each type is registered by name with its base class (register), and
    made by name (make).
    
    A component is tuned by its attrs: its class declares them, with their defaults, in
    ATTRS (see Attrs.js), and a map gives values for them. A component's attrs, all of
    them, are in this.attrs.
    
    A component works in its map's own cells, from its cell (0, 0) (so a map comes out the
    same wherever it is in the world): at, wkey and local take them to where they are in
    the world (its map's origin: see GameMap.js), and back, for what it asks of the game
    or puts there. */
(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        NOOP = myt.NOOP,
        
        {attrs:{resolve}} = pkg;
    
    pkg.MapComponent = new JSClass('MapComponent', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            ATTRS:[], // the attrs a component of the class takes (see Attrs.js)
            
            /*  Registers Type, a subclass, under name: make(name, game) makes one. */
            register: function(name, Type) {
                this.types[name] = Type;
            },
            
            /*  Whether a type is registered under name. */
            has: function(name) {
                return Object.hasOwn(this.types, name);
            },
            
            /*  Makes a component of the type registered under name, for game, with the
                attrs given ({id:value}; the rest at their defaults). Its `type` is the
                name. Throws for an unknown name. */
            make: function(name, game, attrs) {
                if (!this.has(name)) throw new Error('Unknown ' + this.KIND + ' ' + name);
                const component = new this.types[name](game, attrs);
                component.type = name;
                return component;
            },
            
            /*  The attrs given for a component of the type registered under name, made
                usable: only those given, with any that can't be used skipped with a
                warning saying where. */
            cleanAttrs: function(name, attrs, where) {
                return resolve(this.types[name].ATTRS, attrs, where, true);
            }
        },
        
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(game, attrs) {
            this.game = game;
            this.attrs = resolve(this.klass.ATTRS, attrs, this.klass.KIND);
            this.origin = [0, 0]; // its map's (see GameMap.makeComponents)
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Its map's cell (x, y) (see above), where it is in the world: [x, y]. */
        at: function(x, y) {return [x + this.origin[0], y + this.origin[1]];},
        
        /*  Its map's cell (x, y)'s key in the world (the game's: see Game.key). */
        wkey: function(x, y) {return (x + this.origin[0]) + ',' + (y + this.origin[1]);},
        
        /*  The world's cell (x, y), as its map's: [x, y]. */
        local: function(x, y) {return [x - this.origin[0], y - this.origin[1]];},
        
        /*  Whether the world's cell (x, y) is in its map (as World.mapAt has it: within
            WORLD_LIMIT of its cell (0, 0)). */
        isMine: function(x, y) {
            const limit = pkg.cfg.WORLD_LIMIT;
            return Math.abs(x - this.origin[0]) <= limit && Math.abs(y - this.origin[1]) <= limit;
        },
        
        /*  What it keeps, as JSON-ready data, and back again (throwing if it's malformed). */
        exportState: () => ({}),
        importState: NOOP // function(_state) {}
    });
})(hc);
