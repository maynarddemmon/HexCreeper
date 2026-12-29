/*  Vaulting (a module included in Game; Maynard, 12-29): a pole in a hand (an item kind with
    pole: a spear, a pike, a quarterstaff, a ten-foot pole; equipped, or only held to carry it)
    helps a piece up and over, yours and the enemies' alike.
    
    Climbing: what it steps up or down without a climb (see Terrain.stepHeightOf) is the
    vaultStep rule's times as much. It costs it nothing, and is there each time.
    Jumping: it can vault: jump the vaultFar rule's hexes further (see Movement.jumpCells), and
    over what's the vaultOver rule's times as high. A jump it could make without isn't one.
    Having vaulted, it can't again for the vaultRefresh rule's turns (the effect vaulted: see
    Effects.js); it can still jump.
    Traits add to each (see Traits.js: vaultStep, vaultFar, vaultOver). Lying prone, a pole's no
    help. Enemies vault as they jump, only over gaps, where walking would take the long way
    round (see Movement.jumpCells, SquadAI.jumpOf, Terrain.distanceField). */
(pkg => {
    'use strict';
    
    const {EFFECT_VAULTED, hex} = pkg,
        
        // The jumps of n hexes, once for each n (see vaultsFrom): [the steps of each of the two
        // lines there, either side of a straight one, [[dx, dy], ...]]
        LINES = new Map(),
        OFFSETS = new Map(), // n -> where each of those goes (see vaultOffsets)
        AROUND = [],         // n -> the cells within n of (0, 0)
        aroundOf = n => (AROUND[n] ??= hex.disk(0, 0, n)),
        linesOf = n => {
            if (!LINES.has(n)) {
                LINES.set(n, hex.disk(0, 0, n).filter(c => hex.dist(c, {x:0, y:0}) === n).map(to => [1, -1].map(nudge => {
                    const cells = hex.line({x:0, y:0}, to, nudge);
                    return cells.slice(1).map((c, i) => [c.x - cells[i].x, c.y - cells[i].y]);
                })));
            }
            return LINES.get(n);
        };
    
    pkg.Vaulting = new JS.Module('Vaulting', {
        /*  The pole piece p has in a hand, that isn't broken, or null (lying prone, too). */
        poleOf: function(p) {
            const it = (p?.inventory?.items ?? []).find(i => i.at && this.itemKind(i).pole && this.inHand(i) && !this.isBroken(i));
            return it && !this.isProne(p) ? it : null;
        },
        
        /*  How many times as high a step piece p takes without a climb, for its pole; 1 without
            one. */
        vaultStepOf: function(p) {
            return this.poleOf(p) ? Math.max(1, (this.gameMap.rules.vaultStep ?? 1) + this.traitSum(p, 'vaultStep')) : 1;
        },
        
        /*  How piece p could vault, {far (hexes further than it jumps), over (how many times as
            high)}, or null without a pole; ready or not (see canVault). */
        vaultOf: function(p) {
            const {vaultFar = 0, vaultOver = 1} = this.gameMap.rules;
            return this.poleOf(p) ? {far:vaultFar + this.traitSum(p, 'vaultFar'), over:Math.max(1, vaultOver + this.traitSum(p, 'vaultOver'))} : null;
        },
        
        /*  The vaults of n hexes, wherever they're from (not through a bridge), as vaultsFrom's:
            [{dx, dy, over}], offsets. */
        vaultOffsets: n => {
            if (!OFFSETS.has(n)) {
                OFFSETS.set(n, linesOf(n).map(sides => {
                    const [a, b] = sides.map(steps => {
                        let x = 0, y = 0;
                        return steps.map(([dx, dy]) => [x += dx, y += dy]);
                    });
                    return {dx:a[n - 1][0], dy:a[n - 1][1], over:a.slice(0, -1).map((c, i) => c.join() === b[i].join() ? [c] : [c, b[i]])};
                }));
            }
            return OFFSETS.get(n);
        },
        
        /*  Whether piece p can vault now: it has a pole, and hasn't lately. */
        canVault: function(p) {return !this.effectOn(p, EFFECT_VAULTED) && !!this.poleOf(p);},
        
        /*  Piece p has vaulted (see Movement.jumpPiece). */
        vaulted: function(p) {this.addEffect(p, EFFECT_VAULTED, this.gameMap.rules.vaultRefresh ?? 0);},
        
        /*  The jumps of n hexes from (x, y) (more than the two of Movement.jumpsFrom), [{x, y,
            over}]: where each lands, and the cells it passes over, a step at a time, each step's
            one or two (it goes along an edge between them): [[[x, y], ...], ...]. As jumpsFrom's
            by a bridge, one only if it lands on the same cell either way. */
        vaultsFrom: function(x, y, n) {
            // (Near enough one to go through it: nearBridge looks two cells off)
            if (!aroundOf(n - 2).some(c => this.nearBridge(x + c.x, y + c.y))) {
                return this.vaultOffsets(n).map(({dx, dy, over}) => ({
                    x:x + dx, y:y + dy, over:over.map(step => step.map(([ox, oy]) => [x + ox, y + oy]))
                }));
            }
            const out = [];
            for (const sides of linesOf(n)) {
                const [a, b] = sides.map(steps => {
                        let at = [x, y];
                        return steps.map(([dx, dy]) => (at = this.step(...at, dx, dy)));
                    }), [lx, ly] = a[n - 1];
                if (lx !== b[n - 1][0] || ly !== b[n - 1][1]) continue;
                out.push({x:lx, y:ly, over:a.slice(0, -1).map((c, i) => c[0] === b[i][0] && c[1] === b[i][1] ? [c] : [c, b[i]])});
            }
            return out;
        }
    });
})(hc);
