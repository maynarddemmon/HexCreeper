/*  Knockback (a module included in Game; Maynard, 12-23: "a good mechanic in general"):
    what a blow of some damage types does besides the harm. A type with "knock" ([min, max]:
    see Damage.js; blast 1 to 3, sonic 1) shoves the piece it hurts that many cells
    straight away from where it came from: anything that does such damage, a crystal, a mine
    or an attack, to anyone (see Combat.strike, Fixtures.fixtureEffect, Discharges.js).
    
    How far is the knockBack rule's, of cells (rolled) and weight (kg, with what it
    carries), rounded: the heavy go less far, an ogre hardly at all. First it may stand firm
    (Maynard, 12-23): the knockResist rule's chance (%), of its stats as they are now (its
    strength and agility; see Needs.statVars) and cells, how far it would go, that it isn't
    moved, nor knocked down. It goes as through the
    air: nothing on the way matters but where it comes down. What it can't go onto stops
    it (a wall, a piece, a fixture in the way, a climb up, too low a ceiling), after trying
    the way either side; a drop of more than a step, it falls, and stays where it lands,
    taking the fall's damage (see Terrain.fallDamage: a liquid cushions it); a hole, it
    falls to its death. Then the knockProne rule's chance (%), of cells (how far it went)
    and drop (m, how far it fell), that it ends up prone. A piece shoved out of range of one
    it's linked to is parted from it (see Swimming.sweptApart). Where it lands it's as if it
    had stepped there: what's sharp cuts it, and crystals notice it (see steppedNear). */
(pkg => {
    'use strict';
    
    const {VITAL_UNIT, DAMAGE_BLUDGEONING, rollD100} = pkg,
        {I18N:{get:i18n}} = myt;
    
    pkg.Knockback = new JS.Module('Knockback', {
        /*  How many cells harm parts ([{type, crit, dmg}]: what got through, see
            Harms.harmParts, Combat.hitDamage) could knock what it hurt: the most of its
            types' ([min, max]), or null if none does. */
        knockOf: function(parts) {
            return parts.filter(d => (d.crit ?? 0) + (d.dmg ?? 0) > 0).map(d => pkg.Damage.knockOf(d.type)).filter(Boolean)
                .reduce((a, b) => a && a[1] >= b[1] ? a : b, null);
        },
        
        /*  Piece p, just hurt by parts (as knockOf) from from ({x, y}: a piece, a fixture),
            is knocked away from it (see above), if it's still there. Logged. Returns
            whether it was moved. */
        knockBack: function(p, from, parts) {
            const span = this.pieces.has(p.id) && !this.over ? this.knockOf(parts) : null;
            if (!span) return false;
            const n = Math.round(this.rule('knockBack', {cells:this.rollRange(...span), weight:this.weightOf(p)})) || 0,
                way = n > 0 ? this.knockWay(p, from, n) : null;
            if (!way) return false;
            const roll = rollD100(() => this.combatRoll()), chance = this.knockResistChance(p, n);
            if (roll <= chance) {
                this.fx(p.x, p.y, i18n('fx-stands-firm'), '--miss', {});
                this.logCombat({kind:'stands-firm', a:this.whoOf(p), roll, chance});
                return false;
            }
            this.thrown(p, way);
            return true;
        },
        
        /*  Piece p goes where way says (see knockWay), and what happens there happens (see
            above). blown: by the wind (see Gusts.js), so it isn't knocked down unless it falls,
            and what it's linked to is seen to once they've all been. */
        thrown: function(p, way, {blown = false} = {}) {
            // (How many times anyone has been: the enemies' plans are made again then, see SquadAI)
            this.knocks = (this.knocks ?? 0) + 1;
            const {x, y, cells, drop, hole} = way,
                // (In sight where it was: it's told even knocked out of sight, see Combat.whoOf)
                seen = this.inSight(p.x, p.y);
            if (hole) {
                this.logCombat({kind:'knocked-in', a:this.whoOf(p, seen), hole:this.surfaceOf(this.terrainAt(x, y))?.name?.toLowerCase() ?? ''});
                this.fallInto(p, x, y);
                return;
            }
            const hp = drop > 0 ? this.fallDamage(drop, x, y) : 0;
            this.applyMoves(p, [[p.id, x, y]]);
            this.logCombat({kind:blown ? 'blown' : 'knocked', a:this.whoOf(p, seen), cells, height:drop, hp});
            if (hp > 0) this.damage(p, hp, null, null, {type:DAMAGE_BLUDGEONING});
            if (!this.pieces.has(p.id) || this.over) return;
            if (!blown) this.sweptApart(p);
            if (!this.isProne(p) && (!blown || drop > 0) && rollD100(() => this.combatRoll()) <= this.rule('knockProne', {cells, drop})) {
                this.goProne(p);
                this.fx(p.x, p.y, i18n('fx-knocked-down'), '--miss', {});
                this.logCombat({kind:'knocked-down', a:this.whoOf(p, seen)});
            }
            this.cutStep(p);
            this.burnStep(p);
            this.steppedNear(p);
        },
        
        /*  How likely (%, whole, 0 to 100) piece p is to stand firm, about to be knocked cells
            cells (see above). */
        knockResistChance: function(p, cells) {
            const n = Math.floor(this.rule('knockResist', {...this.statVars(p), cells}));
            return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
        },
        
        /*  Where piece p goes, knocked n cells away from from (at random, if that's where it
            is): {x, y, cells (how far), drop (m, 0 for none), hole (whether it's one)}, or null
            if it can't move at all. straight: not to either side of straight away (the wind). */
        knockWay: function(p, from, n, straight = false) {
            const {dirs, center} = pkg.hex,
                // (As seen from there: through a bridge, see Terrain.wayTo)
                to = this.wayTo(from, p).to,
                [ax, ay] = center(from.x, from.y), [bx, by] = center(to.x, to.y),
                angle = ax === bx && ay === by ? 2 * Math.PI * this.combatRoll() : Math.atan2(by - ay, bx - ax),
                [ox, oy] = center(0, 0),
                off = ([dx, dy]) => {
                    const [x, y] = center(dx, dy), a = Math.atan2(y - oy, x - ox) - angle;
                    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
                },
                // (The nearest to straight away, then those within a cell's side of it)
                ways = dirs.map(d => ({d, off:off(d)})).filter(w => w.off <= Math.PI / 3 + 1e-6).sort((a, b) => a.off - b.off).slice(0, straight ? 1 : 3),
                height = this.heightOf(p);
            let {x, y} = p, cells = 0;
            for (let i = 0; i < n; i++) {
                let next = null;
                for (const {d:[dx, dy]} of ways) {
                    const [nx, ny] = this.step(x, y, dx, dy);
                    if (this.isHole(nx, ny)) return {x:nx, y:ny, cells:cells + 1, drop:0, hole:true};
                    if (!this.isOpen(nx, ny) || this.pieceAt(nx, ny) || !this.roomFor(p, nx, ny)) continue;
                    const rise = this.climbRiseOf(x, y, nx, ny, height), climb = this.isClimb(rise, p);
                    if (climb && rise > 0) continue;
                    next = {x:nx, y:ny, drop:climb ? -rise : 0};
                    break;
                }
                if (!next) break;
                ({x, y} = next);
                cells++;
                if (next.drop) return {x, y, cells, drop:next.drop, hole:false};
            }
            return cells ? {x, y, cells, drop:0, hole:false} : null;
        },
        
        /*  Piece p goes over into the hole on (x, y), to its death: what it had is lost with
            it (see Items.leaveRemains). */
        fallInto: function(p, x, y) {
            this.motionFx(p, [p.x, p.y], [x, y]);
            this.gameMap.board.delete(this.key(p.x, p.y));
            p.x = x;
            p.y = y;
            this.placed(p);
            this.gameMap.board.set(this.key(x, y), p.id);
            const hp = p.vitals.hp;
            this.damage(p, Math.ceil((hp.value - hp.min) / VITAL_UNIT) + 1, null);
        }
    });
})(hc);
