/*  What the view animates (a module included in Game): effects (floating text,
    flashes, bursts), pieces' moves, and in the enemies' turn when each squad's actions
    play. */
(pkg => {
    'use strict';
    
    const {cfg:{ANIM}} = pkg;
    
    pkg.Animation = new JS.Module('Animation', {
        // An effect at (x, y), for the view to play. opts.follow, a piece's id, keeps it on
        // that piece, wherever it's drawn (moving with it), while it's there.
        fx: function(x, y, text, color, opts = {}) {
            this.effects.push({x, y, text, color, t0:this.actionStart() + (opts.delay || 0), ...opts});
            if (opts.bump && this.inSight(x, y)) this.actionTakes(pkg.animMs(ANIM.BUMP_MS));
        },
        
        // The view animates pieces' moves (motions: {id, from:[x, y], to:[x, y], jump, t0,
        // dur}) and effects. In the enemies' turn each squad is a track: its actions play
        // one after another, so you can follow them, and all squads play at once. A move or
        // effect made during an action starts when the action does. Your actions play at
        // once (no track), and a piece you move drops any move of its still playing. None
        // of this is saved. What you can't see takes no time (an enemy's move between cells
        // out of sight, a bump out of sight), so it holds nothing up.
        clearAnimation: function() {
            this.motions = [];
            this.track = null;            // the squad (its leader's id) acting, or null for you
            this.trackEnds = new Map();   // track -> when its next action may start
            this.openAction = null;       // the track's action being made: {t0, dur}
        },
        
        // When what's being done now shows: now, or for a squad, when its action starts.
        // With animation off, everything shows at once.
        actionStart: function() {
            const now = performance.now();
            let t = now;
            if (this.track != null && ANIM.on) {
                this.openAction ??= {t0:Math.max(now, this.trackEnds.get(this.track) ?? 0), dur:0};
                t = this.openAction.t0;
            }
            return t;
        },
        
        // The action being made takes at least ms.
        actionTakes: function(ms) {
            if (this.openAction) this.openAction.dur = Math.max(this.openAction.dur, ms);
        },
        
        // The squad's action is done: its next starts when this one has played.
        endAction: function() {
            if (this.track != null && this.openAction) {
                this.trackEnds.set(this.track, this.openAction.t0 + this.openAction.dur);
            }
            this.openAction = null;
        },
        
        // Piece p moved from one cell to another (by a jump, or a step). Nothing to animate
        // with animation off, or for an enemy that's out of your sight before and after.
        motionFx: function(p, from, to, jump = false) {
            const now = performance.now(),
                dur = pkg.animMs(jump ? ANIM.JUMP_MS : ANIM.MOVE_MS);
            this.motions = this.motions.filter(m => now < m.t0 + m.dur && !(this.track == null && m.id === p.id));
            if (ANIM.on && (p.owner !== 'enemy' || this.inSight(...from) || this.inSight(...to))) {
                this.motions.push({id:p.id, from, to, jump, t0:this.actionStart(), dur});
                this.actionTakes(dur);
            }
        },
        
        // When everything animating will have finished.
        animationEnd: function() {
            return Math.max(performance.now(), ...this.motions.map(m => m.t0 + m.dur), ...this.trackEnds.values());
        }
    });
})(hc);
