/*  Bedrolls (a module included in Game; Maynard, 1-2: "A bedroll can be placed down on a hex.
    When you rest or sleep on that hex you get the following benefit"). Rolled up, a bedroll is
    an item (an item kind's bed: see ItemKinds.js); laid out, it's a fixture (the kind that
    names: one with a bed of its own, see FixtureKinds.js), flat, in nobody's way.
    
    A piece of yours resting on one (on its hex) gets over its weariness too (see Needs.js:
    else only sleep lifts it), its bed's rest times as fast as sleep does it (half); asleep on
    one, its bed's sleep times as fast as it would (twice).
    
    A piece of yours lays one out for an action (playerLayBed), where it stands: one it carries,
    or that lies on the ground in its reach. There can be no other fixture there, nor a slide,
    nor fire, nor more than a film of liquid. It rolls it up (playerRollBed), from its hex or
    one next to it, for an action: back where it carried it, on a carrying strap, say, if
    there's still room there; or where it carries things; or a free hand; or else it's left
    there, rolled up. Burnt or broken, it's gone. */
(pkg => {
    'use strict';
    
    const WET = 2; // the deepest liquid one's laid out on (mm)
    
    pkg.Beds = new JS.Module('Beds', {
        /*  What piece p lies on, if it's a bed (see FixtureKinds.js): {item, rest, sleep}, how
            many times as fast as sleep does it a rest there lifts weariness, and as it would
            sleep does; or null. */
        bedAt: function(p) {
            const f = this.fixtureAt(p.x, p.y);
            return f ? this.fixtureType(f).bed : null;
        },
        
        // ---- Laying one out ----
        /*  The bedrolls piece p could lay out: those it carries, then those on the ground in
            its reach: [{item, holder (what it's in)}]. */
        bedsOf: function(p) {
            const out = [], add = (holder, mine) => this.eachItem(holder, (item, within) => {
                if (this.itemKind(item).bed && !this.isBroken(item)) out.push({item, holder:within, mine});
            });
            if (p?.owner !== 'player') return out;
            add(p, true);
            for (const top of this.reachHolders(p)) if (/^(ground|near:)/.test(top.ref)) add(this.inTop(top), false);
            return out;
        },
        
        /*  Why piece p can't lay out bedroll it where it stands: '' if it can, else 'over',
            'player', 'missing' (it has no such thing, nor is there one in its reach),
            'bed-room' (there's something there already), 'bed-wet', 'bed-fire', or 'ap'. */
        layBedProblem: function(p, it) {
            const {x, y} = p ?? {};
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !this.bedsOf(p).some(b => b.item === it) ? 'missing' :
                this.world.fixtures.has(this.key(x, y)) || this.slideAt(x, y) || this.isHole(x, y) ? 'bed-room' :
                (this.liquidOn(x, y)?.mm ?? 0) > WET ? 'bed-wet' : this.isFlameAt(x, y) ? 'bed-fire' : this.canAct(p) ? '' : 'ap';
        },
        
        /*  Piece p of yours lays out bedroll it where it stands (see layBedProblem), for an
            action. Returns whether it did. */
        playerLayBed: function(p, it) {
            const found = this.bedsOf(p).find(b => b.item === it);
            return this.doAction(p, !this.layBedProblem(p, it), null, () => {
                const {x, y} = p, rng = this.rngFor('bed', it.id, this.turn), one = this.takeOut(found.holder, it, 1),
                    f = this.makeFixture(x, y, this.itemKind(one).bed, rng);
                // (Itself, as worn as it is, to be rolled up again; and where it was carried, to
                // go back there, as a sword does in its scabbard: see Equipment.stowTargets)
                if (found.mine && found.holder.kind !== undefined) one.sheath = found.holder.id;
                this.unequip(one);
                Object.assign(f, {facing:Math.floor(6 * rng()), revealedAt:this.turn, item:one});
                this.rememberFixture(x, y);
                this.gameMap.fixtures.set(this.key(x, y), f);
                this.world.changed();
                this.logCombat({kind:'bed-lay', a:this.whoOf(p), what:this.itemName(one)});
            });
        },
        
        // ---- Rolling it up ----
        /*  The bedroll laid out on (x, y) that piece p could roll up, or null: not with
            somebody else on it. */
        bedToRoll: function(p, x, y) {
            const f = this.canAct(p) ? this.fixtureAt(x, y) : null, own = x === p?.x && y === p?.y;
            return f && this.fixtureType(f).bed?.item && (own || this.inReach(p, x, y) && !this.pieceAt(x, y)) ? f : null;
        },
        
        /*  Piece p of yours rolls up the bedroll on (x, y) (see bedToRoll), for an action.
            Returns whether it did. */
        playerRollBed: function(p, x, y) {
            const f = this.bedToRoll(p, x, y);
            return this.doAction(p, !!f, null, () => {
                const it = f.item ?? this.makeItem(this.fixtureType(f).bed.item, 1);
                this.rememberFixture(x, y);
                this.gameMap.fixtures.delete(this.key(x, y));
                this.world.changed();
                this.logCombat({kind:'bed-roll', a:this.whoOf(p), what:this.itemName(it)});
                this.giveItem(p, it);
            });
        },
        
        // ---- Either, from the piece menu ----
        /*  What the menu's Bedroll does for piece p: {roll:true} (it's on one, to roll up),
            {item} (the first it has to lay out: one it carries), or null for neither. */
        bedChoice: function(p) {
            if (p?.owner !== 'player') return null;
            const item = this.bedAt(p)?.item ? null : this.bedsOf(p).find(b => b.mine)?.item;
            return this.bedAt(p)?.item ? {roll:true} : item ? {item} : null;
        },
        canBedroll: function(p) {
            const choice = this.bedChoice(p);
            return !!choice && (choice.roll ? !!this.bedToRoll(p, p.x, p.y) : !this.layBedProblem(p, choice.item));
        },
        playerBedroll: function(p) {
            const choice = this.bedChoice(p);
            return !!choice && (choice.roll ? this.playerRollBed(p, p.x, p.y) : this.playerLayBed(p, choice.item));
        }
    });
})(hc);
