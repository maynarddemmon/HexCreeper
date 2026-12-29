/*  Parts: so much of each of some things, {id:n}: a liquid's fluids, in mL (see
    Liquids.js); what lies on a cell, its mix (see Terrain.js); what a fixture holds (see
    FixtureKinds.js, holds); what an absorbent is soaked with (see Absorbents.js). Their sums,
    shares and splits, worked out one way everywhere (pkg.Parts: helpers, not a module of
    Game), each part in the order the parts have them, so what comes of them is always the
    same, to the last digit.
    
    A part with less of it than TRACE (a millionth of a milliliter) is none, where a split
    leaves it (see split). (Some keep their own: what lies on a cell, Flow.js; a cloud,
    Gases.js.) */
(pkg => {
    'use strict';
    
    const TRACE = 1e-6;
    
    pkg.Parts = {
        TRACE,
        
        /*  How much there is of parts (null or undefined: none) all together, or of those
            whose ids only says yes to. */
        total: (parts, only = null) => {
            let n = 0;
            for (const [id, v] of Object.entries(parts ?? {})) if (!only || only(id)) n += v;
            return n;
        },
        
        /*  Each part's share of them all, {id:share}: {} if there's nothing. */
        shares: parts => {
            const all = pkg.Parts.total(parts);
            return all > 0 ? Object.fromEntries(Object.entries(parts).map(([id, v]) => [id, v / all])) : {};
        },
        
        /*  Parts each times f: new parts (of shares, so much of each: see shares). */
        scale: (parts, f) => Object.fromEntries(Object.entries(parts ?? {}).map(([id, v]) => [id, v * f])),
        
        /*  Parts a and b together: new parts (a's, then b's that a hasn't). */
        add: (a, b) => {
            const out = {...a};
            for (const [id, v] of Object.entries(b ?? {})) out[id] = (out[id] ?? 0) + v;
            return out;
        },
        
        /*  Takes parts b from parts a, changing a (b's are of a's). Returns a. */
        subtract: (a, b) => {
            for (const [id, v] of Object.entries(b ?? {})) a[id] -= v;
            return a;
        },
        
        /*  Takes share (0 to 1) of each of parts (or of those whose ids only says yes to)
            out of them, changing parts: a part left with less than trace is gone. Returns
            what's taken, new parts. */
        split: (parts, share, trace = TRACE, only = null) => {
            const out = {};
            for (const [id, v] of Object.entries(parts)) {
                if (only && !only(id)) continue;
                out[id] = v * share;
                parts[id] = v - v * share;
                if (parts[id] < trace) delete parts[id];
            }
            return out;
        },
        
        /*  Drops the parts with no more than trace of them, changing parts. Returns them. */
        prune: (parts, trace = TRACE) => {
            for (const [id, v] of Object.entries(parts)) if (!(v > trace)) delete parts[id];
            return parts;
        },
        
        /*  The ids of the parts with more than above of them, in order. */
        present: (parts, above = 0) => Object.keys(parts ?? {}).filter(id => parts[id] > above),
        
        /*  The id of the part there's the most of (of those with as much, the first), or
            null if there are none. */
        main: parts => Object.entries(parts ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
    };
})(hc);
