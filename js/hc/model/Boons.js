/*  Boons (Maynard, 12-25; a module included in Game): what a leader's backgrounds do for
    those it leads: every piece linked below it, however far down, that's near enough.
    
    A trait's `boon` (a background is a trait: see Traits.js) is
        skills       {skill id:n}: added to its skill's level (see Skills.skillLevel)
        untrained    whether those skills can be used untrained
        damage       added to the damage of any attack of its (see Combat.damageParts)
        hp           added to its max HP
        xp           % more XP than it earns
        share        % of the XP it earns that its leader gets too (it loses none of it)
    each times the leader's boon size, the boonSize rule's, of its stats (its charisma).
    
    It reaches as far as the boonRange rule's hexes, of the leader's rank (see Links.js:
    how it's organized) and stats, straight from the leader to each it leads, not link by
    link: one out of its own leader's range may be in its leader's leader's. Of the same
    boon from more than one of them a piece has the best; different ones all count. (Each
    leader has its share of the XP.) The one at the top has none.
    
    What it adds to max HP is kept on the piece (boonHp, saved), and brought up to date
    whenever pieces move, or their links or their leaders' stats change (see settleBoons).
    
    For the enemies' planning, what a piece would have were they elsewhere: see withPlaces. */
(pkg => {
    'use strict';
    
    const isNum = n => Number.isFinite(n) && n >= 0,
        AMOUNTS = ['damage', 'hp', 'xp', 'share'],
        
        // piece -> what it was last worked out from, and the boons its traits give (see boonsGiven)
        given = new WeakMap();
    
    /*  A trait's boon as the data has it (see above), made usable, as a Map: 'damage', 'hp',
        'xp', 'share' and 'skill:<id>' -> n, and 'use:<id>' -> 1 for a skill it lets them use
        untrained; or null if it isn't one. */
    pkg.parseBoon = v => {
        const {skills = {}, untrained = false, ...rest} = pkg.isObj(v) ? v : {skills:null};
        if (!pkg.isObj(skills) || !Object.values(skills).every(isNum) || typeof untrained !== 'boolean' ||
            !Object.entries(rest).every(([k, n]) => AMOUNTS.includes(k) && isNum(n))) return null;
        return new Map([
            ...Object.entries(rest), ...Object.entries(skills).map(([id, n]) => ['skill:' + id, n]),
            ...untrained ? Object.keys(skills).map(id => ['use:' + id, 1]) : []
        ]);
    };
    
    pkg.Boons = new JS.Module('Boons', {
        // ---- What a leader gives ----
        /*  The boons piece p's traits give those it leads, before its boon size: a Map (see
            parseBoon), the best of each. */
        boonsGiven: function(p) {
            const was = given.get(p);
            if (was && was.backgrounds === p.backgrounds && was.traits === p.traits && was.species === p.species) return was.boons;
            const boons = new Map();
            for (const id of this.traitIds(p)) {
                for (const [k, n] of pkg.traitById(id)?.boon ?? []) if (!(boons.get(k) >= n)) boons.set(k, n);
            }
            given.set(p, {backgrounds:p.backgrounds, traits:p.traits, species:p.species, boons});
            return boons;
        },
        
        /*  Piece p's boon size, and how far its boons reach (hexes): the boonSize and
            boonRange rules', whole, at least 0. */
        boonSize: function(p) {return this._boonRule('boonSize', p);},
        boonRange: function(p) {return this._boonRule('boonRange', p);},
        _boonRule: function(rule, p) {
            return Math.max(0, Math.floor(this.rule(rule, {...this.statVars(p), rank:p.rank ?? 1})) || 0);
        },
        
        /*  Whether piece p is near enough to leader for its boons. */
        inBoonRange: function(leader, p) {
            const at = q => {
                const c = this._places?.(q.id);
                return c ? {x:c[0], y:c[1]} : q;
            };
            return this.cellDist(at(leader), at(p)) <= this.boonRange(leader);
        },
        
        // ---- What one it leads has ----
        /*  Those above piece p (its leader, that one's, and so on), the nearest first, that
            give boon key (see parseBoon; any, if not given), near enough to it. */
        boonLeaders: function(p, key = null) {
            const out = [];
            for (let a = p.parentId ? this.parent(p) : null; a; a = this.parent(a)) {
                const boons = this.boonsGiven(a);
                if ((key === null ? boons.size : boons.has(key)) && this.boonSize(a) > 0 && this.inBoonRange(a, p)) out.push(a);
            }
            return out;
        },
        
        /*  What piece p has of boon key (see parseBoon): the best of those above it, 0 for
            none. */
        boonOf: function(p, key) {
            if (!p.parentId) return 0;
            return this.boonLeaders(p, key).reduce((n, a) => Math.max(n, this.boonsGiven(a).get(key) * this.boonSize(a)), 0);
        },
        
        /*  Whether one above piece p lets it use the skill with this id untrained. */
        boonLetsUse: function(p, id) {return !!p.parentId && this.boonLeaders(p, 'use:' + id).length > 0;},
        
        /*  All the boons piece p has, for the view: [{key, n, from (the leader it has it
            from)}], the best of each; not a leader's share of its XP. */
        boonsHad: function(p) {
            const best = new Map();
            for (const a of this.boonLeaders(p)) {
                const size = this.boonSize(a);
                for (const [key, v] of this.boonsGiven(a)) {
                    const n = v * size;
                    if (key !== 'share' && n > 0 && !(best.get(key)?.n >= n)) best.set(key, {key, n, from:a});
                }
            }
            return [...best.values()];
        },
        
        /*  Runs fn, as if each piece were where places(id) has it, [x, y] (undefined: where
            it is), for its boons. Returns what it does. */
        withPlaces: function(places, fn) {
            const was = this._places;
            this._places = places;
            try {
                return fn();
            } finally {
                this._places = was;
            }
        },
        
        // ---- Max HP ----
        /*  Brings what boons add to each piece's max HP up to date (see above). Losing some
            doesn't kill (see Vitals.syncHp). */
        settleBoons: function() {
            for (const p of this.pieces.values()) {
                if (!p.vitals || !p.parentId && !p.boonHp) continue;
                const n = this.boonOf(p, 'hp');
                if (n === (p.boonHp ?? 0)) continue;
                if (n) p.boonHp = n; else delete p.boonHp;
                this.updateMaxHp(p);
            }
        }
    });
})(hc);
