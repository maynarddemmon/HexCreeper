/*  What the view animates (a module included in Game): effects (floating text,
    flashes, bursts), pieces' moves, and in the enemies' turn when each squad's actions
    play. */
(pkg => {
    'use strict';
    
    const {cfg:{ANIM, MISSILE}} = pkg;
    
    pkg.Animation = new JS.Module('Animation', {
        // An effect at (x, y), for the view to play. opts.follow, a piece's id, keeps it on
        // that piece, wherever it's drawn (moving with it), while it's there. While a
        // missile flies (see flight), it waits till it lands, without a bump (the missile
        // has that).
        fx: function(x, y, text, color, opts = {}) {
            // (Not in a map that isn't shown: see Game.withMap; nor on a piece that's gone)
            if (this.offView) return;
            if (opts.follow != null && !this.pieces.has(opts.follow)) return;
            // (Nor on one you don't know is there: see Stealth.js, lurking)
            if (this.isLurking(this.pieces.get(opts.follow) ?? this.pieceAt(x, y))) return;
            if (this.fxDelay && opts.bump) opts = {...opts, bump:null};
            // (A bump goes toward (x, y) as seen from where its piece is now, before it moves
            // on (into the cell of what it killed, say): through a bridge, where that is on
            // its side, see Terrain.wayTo)
            if (opts.bump?.from) opts = {...opts, bump:{...opts.bump, to:this.wayTo(opts.bump.from, {x, y}).to}};
            this.effects.push({
                x, y, text, color, t0:this.actionStart() + (opts.delay || 0) + this.fxDelay,
                ...opts
            });
            if (opts.bump && this.inSight(x, y)) this.actionTakes(pkg.animMs(ANIM.BUMP_MS));
        },
        
        /*  Piece a's attack (see Attacks.attackOption), a throw or a shot, flies to (x, y)
            (see missileFx), and what fn does (the hit, the miss, where it lands) shows once
            it lands there. Returns what fn does. */
        flight: function(a, attack, x, y, fn) {
            const delay = this.missileFx(a, attack, x, y);
            this.fxDelay += delay;
            try {
                return fn();
            } finally {
                this.fxDelay -= delay;
            }
        },
        
        /*  What's thrown or shot in piece a's attack (or the arcs of an attack of its own: see
            Traits.js, attack) flies from it to (x, y), white, a
            missile effect: {from, shape, length, width, size, spin} (see missileLook), for
            HEX_MS a hex (cfg.MISSILE). Not with animation off, or if neither end is in
            sight, or for a melee attack. Returns how long it flies (ms), or 0. */
        missileFx: function(a, attack, x, y) {
            const it = attack?.kind === 'thrown' ? attack.item : attack?.kind === 'ranged' ? attack.ammo.item : null;
            if (!(it || attack?.innate) || !ANIM.on || this.offView || !(this.inSight(a.x, a.y) || this.inSight(x, y))) return 0;
            // (Through a bridge, it comes out of the twin's face: from where a is, as seen
            // from there)
            const way = this.wayTo(a, {x, y}),
                from = way.bridge ? [a.x + way.bridge.move[0], a.y + way.bridge.move[1]] : [a.x, a.y],
                ms = way.dist * MISSILE.HEX_MS,
                dur = pkg.animMs(Math.min(MISSILE.MAX_MS, Math.max(MISSILE.MIN_MS, ms)));
            this.fx(x, y, '', '--missile', {missile:{from, ...it ? this.missileLook(it) : {...attack.innate.splash ? {shape:'dot', size:0.18, width:0.06} : {shape:'wave', size:0.45, width:0.06}, color:attack.innate.color}}, dur, bump:{from:a}});
            this.actionTakes(dur + pkg.animMs(ANIM.BUMP_MS));
            return dur;
        },
        
        /*  How item it looks in flight: its kind's missile (see items.json5), or a
            spear's line (cfg.MISSILE.line), its length scaled by its weight. */
        missileLook: function(it) {
            const kind = this.itemKind(it),
                weight = this.itemWeight(it) / it.count,
                scale = Math.min(MISSILE.MAX_SCALE, Math.max(MISSILE.MIN_SCALE, weight / MISSILE.WEIGHT));
            return kind.missile ?? {...MISSILE.line, length:MISSILE.line.length * scale};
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
            this.glides = new Map(); // cell key -> how its ground's still to go (see glideFx)
            this.track = null;            // the squad (its leader's id) acting, or null for you
            this.trackEnds = new Map();   // track -> when its next action may start
            this.tracksFrom = 0;          // when a track's first action may start (see tracksAfter)
            this.openAction = null;       // the track's action being made: {t0, dur}
            this.fxDelay = 0;             // how long effects made now wait: a missile's flight (see flight)
        },
        
        // When what's being done now shows: now, or for a squad, when its action starts.
        // With animation off, everything shows at once.
        actionStart: function() {
            const now = performance.now();
            let t = now;
            if (this.track != null && ANIM.on) {
                this.openAction ??= {t0:Math.max(now, this.trackEnds.get(this.track) ?? this.tracksFrom), dur:0};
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
        
        /*  What acts from now on waits till all that's acting has played: the enemies, for
            your pieces that fight by themselves (see AutoFight.js). */
        tracksAfter: function() {this.tracksFrom = Math.max(0, ...this.trackEnds.values());},
        
        // Piece p moved from one cell to another (by a jump, or a step). Nothing to animate
        // with animation off, or for an enemy, or a person (see Wander.js), that's out of
        // your sight before and after.
        // Through a bridge, it moves out of the twin's face: from where it was, as seen
        // from where it goes. Knocked back by what a missile brings, it goes once that's
        // landed (see flight).
        motionFx: function(p, from, to, jump = false) {
            const now = performance.now(),
                dur = pkg.animMs(jump ? ANIM.JUMP_MS : ANIM.MOVE_MS),
                way = this.world.bridges.byId.size ? this.wayTo({x:to[0], y:to[1]}, {x:from[0], y:from[1]}) : null,
                start = way?.bridge ? [way.to.x, way.to.y] : from;
            this.motions = this.motions.filter(m => now < m.t0 + m.dur && !(this.track == null && m.id === p.id));
            if (ANIM.on && !this.offView && (p.owner === 'player' || !this.isLurking(p) && (this.inSight(...from) || this.inSight(...to)))) {
                // (cross: from the cell it was on, through a bridge: see RenderPieces.drawCrossings)
                this.motions.push({
                    id:p.id, from:start, to, jump, t0:this.actionStart() + this.fxDelay, dur,
                    ...(way?.bridge ? {cross:from} : {})
                });
                this.actionTakes(this.fxDelay + dur);
            }
        },
        
        /*  The ground on cells ([[x, y]]) has gone up by meters (down: less than 0), to be drawn
            going there (Maynard, 1-1: "fix the animation so the elevators move smoothly up and
            down"; see Elevators.js, View.heightOf), over GLIDE_MS: starts, from a stand, so it
            gathers way; else it goes on at once from wherever it's drawn now, and only slows. */
        glideFx: function(cells, meters, starts) {
            const now = performance.now();
            for (const [k, q] of this.glides) if (now >= q.t0 + q.dur) this.glides.delete(k);
            if (!ANIM.on || this.offView || !cells.some(c => this.inSight(...c))) return;
            for (const [x, y] of cells) {
                const k = this.key(x, y);
                this.glides.set(k, {off:this.glideOf(k, now) - meters, starts, t0:now, dur:pkg.animMs(ANIM.GLIDE_MS)});
            }
        },
        
        /*  How far over where it is the ground on the cell with key k is drawn at now (meters,
            below 0 if it's under it): it's on its way there (see glideFx). */
        glideOf: function(k, now) {
            const q = this.glides.get(k);
            if (!q) return 0;
            const t = Math.max(0, Math.min(1, (now - q.t0) / q.dur));
            return q.off * (q.starts ? 1 - t * t * (3 - 2 * t) : (1 - t) ** 2);
        },
        
        // When everything animating will have finished.
        animationEnd: function() {
            return Math.max(performance.now(), ...this.motions.map(m => m.t0 + m.dur), ...this.trackEnds.values());
        }
    });
})(hc);
