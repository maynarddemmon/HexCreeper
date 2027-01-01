/*  Fixtures bound to the quests' state, and what hums (a module included in Game; Maynard, 12-30:
    "constrain their state off of the quest state. In that way a portcullis can be a generic
    device").
    
    A fixture a map's file puts somewhere (see pkg.parsePlacedFixtures) may have
        follows     {state name:condition}: each of those of its state is what the condition
                    comes to, always, whatever else would set it: any the quests can ask (see
                    Quests.js), {"open":"quests.altar_sanctified.done"}, or a scratch entry a
                    conversation, a node or later a switch sets, {"open":"scratch.gate_open"}.
                    Worked out in every map in play whenever the quests are: after everything
                    you do, and as each turn ends. One that would be in the way of a piece on its
                    cell waits till that's gone. Out of your sight, it's as you last saw it till
                    you see it again (see Fixtures.rememberFixture).
        hums        what it hums, while it's in the way, to a piece of yours next to it: said over
                    it, and in the log, as one comes up to it, once till they've all gone away.
    Both are the fixture's own (f.follows, f.hums), saved with it. */
(pkg => {
    'use strict';
    
    const HUM_MS = 3000; // how long what's hummed hangs over it
    
    pkg.Bound = new JS.Module('Bound', {
        /*  What follows the quests' state does, and what hums is heard (see above). */
        settleBound: function() {
            if (this.over) return;
            this.settleSecrets(); // (those you've been told of: see Secrets.js)
            let scope = null;
            for (const m of this.maps.values()) {
                for (const f of this.fixturesToTick(m).bound) {
                    if (f.follows) this._follow(f, scope ??= this.questScope());
                }
            }
            this._hum();
        },
        
        /** @private Fixture f's state as what it follows has it, of scope (see questScope). */
        _follow: function(f, scope) {
            const kind = this.fixtureType(f), state = {...f.state};
            for (const [name, src] of Object.entries(f.follows)) {
                try {
                    const v = pkg.quests.condition(src)(scope);
                    state[name] = typeof kind.state[name] === 'boolean' ? !!v : v;
                } catch (err) {
                    // (The data's changed since the game was saved, and what it asks of is gone)
                    if (!this._unbound?.has(src)) console.warn('Fixture', f.subtype, 'follows', src + ':', err.message);
                    (this._unbound ??= new Set()).add(src);
                }
            }
            if (Object.keys(state).every(name => state[name] === f.state[name])) return;
            const vars = {...kind.state, ...state, hp:f.hp ?? 0},
                blocks = !((typeof kind.moveCost === 'number' ? kind.moveCost : pkg.attrs.evaluate(kind.moveCost, kind.names, vars)) > 0);
            if (blocks && this.world.board.has(this.key(f.x, f.y))) return;
            const was = this.fixtureDescription(f).join();
            this.rememberFixture(f.x, f.y);
            f.state = state;
            this.world.changed(); // (it may block sight differently now)
            const now = this.fixtureDescription(f).join(', ');
            if (now && now !== was && this.inSight(f.x, f.y)) this.fx(f.x, f.y, now, '--place-ink', {});
        },
        
        /** @private What hums next to a piece of yours is heard, if none that hums the same was
            just before (see above). */
        _hum: function() {
            const mine = this.allPiecesOf('player'), near = new Map();
            for (const m of this.maps.values()) {
                for (const f of this.fixturesToTick(m).bound) {
                    if (!f.hums || f.revealedAt == null || near.has(f.hums) || this.fixtureValue(f, 'moveCost') > 0) continue;
                    if (mine.some(p => p.mapId === m.id && this.cellDist(p, f) === 1)) near.set(f.hums, f);
                }
            }
            for (const [words, f] of near) {
                if (this._humming?.has(words)) continue;
                this.fx(f.x, f.y, words, '--place-ink', {dur:pkg.animMs(HUM_MS)});
                this.logCombat({kind:'hums', what:this.fixtureType(f).name, text:words});
            }
            this._humming = new Set(near.keys());
        }
    });
})(hc);
