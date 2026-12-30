/*  Signs: the boards on a signpost, or on any kind of fixture that has "signs" (Maynard,
    12-24; a module included in Game). A list, of the kind's own (none: []), or of each
    fixture's (f.signs, from a layout's legend or a map file's "fixtures": see LayoutKit.js
    and FixtureKinds.js, parsePlacedFixtures), each
      {"text", "orientation", "height", "color"}
    text         what it says, TEXT_MOST characters at the most (the rest is cut, with a
                 warning);
    orientation  the way its board sticks out from the pole, and points: one of the twelve
                 ORIENTATIONS, every 30 degrees round: the middles of a hex's sides (e, ne, nw,
                 w, sw, se: the ways to the cells next to it) and its corners (n, ene, ese, s,
                 wsw, wnw). "ne" if not given;
    height       how high up the pole its top is, meters (2 if not given);
    color        its board's, and its text's when it's shown: any CSS color, or a --variable
                 ("white" if not given).
    The pole's as tall as its tallest sign (see postHeight). Pointed at, each sign's text is
    shown out past it, the way it points, in its color (see Render.drawSigns). */
(pkg => {
    'use strict';
    
    const {isObj} = pkg,
        {I18N:{get:i18n}} = myt,
        TEXT_MOST = 100,
        DEFAULTS = {orientation:'ne', height:2, color:'white'},
        // Every 30 degrees, from east, counterclockwise
        ORIENTATIONS = ['e', 'ene', 'ne', 'n', 'nw', 'wnw', 'w', 'wsw', 'sw', 's', 'se', 'ese'],
        isColor = c => typeof c === 'string' && (/^--[\w-]+$/.test(c) || CSS.supports('color', c));
    
    pkg.signs = {
        ORIENTATIONS, TEXT_MOST, DEFAULTS,
        
        /*  The way orientation points, as [x, y], one long, in the world (y down). */
        wayOf: orientation => {
            const a = ORIENTATIONS.indexOf(orientation) * Math.PI / 6;
            return [Math.cos(a), -Math.sin(a)];
        },
        
        /*  A list of signs as data has it (see above), made usable, each with all four; or null
            if it doesn't make sense, what's wrong with it given to problem(words). */
        parse: (list, problem = () => {}) => {
            if (!Array.isArray(list)) {
                problem('should be a list of {text, orientation, height, color}');
                return null;
            }
            const out = [];
            for (const [i, s] of list.entries()) {
                const {text, orientation, height, color} = {...DEFAULTS, ...isObj(s) ? s : null},
                    why = !(typeof text === 'string' && !!text.trim()) ? 'text should be what it says' :
                        !ORIENTATIONS.includes(orientation) ? 'orientation should be one of ' + ORIENTATIONS.join(', ') :
                        !(Number.isFinite(height) && height > 0) ? 'height should be meters, above 0' :
                        !isColor(color) ? 'color should be a CSS color' : '';
                if (why) {
                    problem(`[${i}]: ${why}`);
                    return null;
                }
                const long = text.trim().length > TEXT_MOST;
                if (long) console.warn(`Sign cut to ${TEXT_MOST} characters:`, text);
                out.push({text:long ? text.trim().slice(0, TEXT_MOST - 1) + '…' : text.trim(), orientation, height, color});
            }
            return out;
        }
    };
    
    pkg.Signs = new JS.Module('Signs', {
        /*  Fixture f's signs (its own, else its kind's), [] if it has none. */
        signsOf: function(f) {return f.signs ?? this.fixtureType(f).signs ?? [];},
        
        /*  How tall fixture f's pole is, meters: as its tallest sign; or null, if it's not a kind
            that has signs, or it has none on it (see Fixtures.fixtureHeight). */
        postHeight: function(f) {
            const signs = this.signsOf(f);
            return signs.length ? Math.max(...signs.map(s => s.height)) : null;
        },
        
        /*  Words for what fixture f's signs say, and which way, for its status: "cave" (north). */
        signWords: function(f) {
            return this.signsOf(f).map(s => i18n('sign-says', s.text, i18n('way-' + s.orientation)));
        }
    });
})(hc);
