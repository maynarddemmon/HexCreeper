/*  Digging (a module included in Game): digging down into the ground, and a shovel's
    moving what lies on one cell to another.

    Dig (playerDig, for an action, as an attack is) swings the weapon piece p has equipped
    (or its fists) at the ground on its own cell or one next to it in reach (see
    Terrain.reachOf): a hit roll as at a wall (defense 0: see Attacks.strikeThing), then
    its damage less the floor's DR (its solid's material's hardness, after penetration: a
    digging tool's against it, see Combat.toolBonus), as at a wall. The ground is dug in
    blocks of a step (10 cm), each of its solid's digHp (a quarter of its hp if it doesn't
    say: see Solids.js); what a blow has left over goes on into the next, so a hard one can
    dig more than one; what the block it's in has left is its record's hp (saved). It
    knocks off the solid's debris, as a blow at a wall does (a pickaxe's more large pieces,
    a sledgehammer's more small: see Terrain.dropDebris), onto the cell dug. Dug on its own
    cell, the piece (and what lies there) goes down with it. Not where more than DEEP_MM of
    liquid stands, a wall, a hole, a column (a boulder: see Terrain.columnOf), a fixture, a
    piece (but p, on its own), a bridge's or teleporter's cell, or the ground a step above
    its map's bottom (it would be a hole). What's spilled round it runs into it (see
    Flow.settleAround), and a row of ramps that rested on it (a bridge's bank dug away) falls
    if it no longer rests on both ends (see Fixtures.rampSupported).

    A shovel (a weapon with a tool's shovel: see ItemKinds.js, tool), equipped, Shovels
    (playerShovel, the shovelCost rule's points): what lies loose on one cell in p's reach
    (its own, or one next to it: not what's in a fixture) onto another, as much as its
    shovel lifts at once (in the order it lies there, splitting a stack; what's heavier than
    that on its own stays), left there (see Collect.js). Not into a wall or a hole. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {OUTCOME_CRIT, OUTCOME_MISS, OUTCOME_FUMBLE, TERRAIN_STEPS_PER_METER, rollD100} = pkg,
        
        // How deep a block is, mm: a step of the ground's (see Terrain.js)
        BLOCK_MM = 1000 / TERRAIN_STEPS_PER_METER,
        // More than this many mm of liquid standing on a cell, it can't be dug.
        DEEP_MM = 200;
    
    pkg.Digging = new JS.Module('Digging', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {BLOCK_MM, DEEP_MM},
        
        // ---- Digging ----
        /*  The solid (see Solids.js) of the ground at (x, y): its record's column's, or its
            map's plain ground's; null if it isn't open ground. */
        floorSolidAt: function(x, y) {
            const t = this.terrainAt(x, y), m = this.mapAt(x, y) ?? this.gameMap;
            return t && !this.isGroundRecord(t) ? null :
                pkg.solids.get(t?.solid ?? m.tileGenerator?.attrs.baseSolid) ?? null;
        },
        
        /*  The cells piece p could dig (see digProblem): its own and those next to it. */
        digTargets: function(p) {
            return p?.owner === 'player' ? this.cellsAround(p).filter(c => !this.digProblem(p, c.x, c.y)) : [];
        },
        
        /*  Whether piece p could dig anywhere now (see digTargets). */
        canDig: function(p) {return this.digTargets(p).length > 0;},
        
        /*  What against means for the ground at (x, y), for a digging tool (see
            Combat.toolBonus). */
        _floorAgainst: function(x, y) {return {solid:true, material:this.floorSolidAt(x, y)?.material};},
        
        /*  Why piece p can't dig the ground at (x, y) (see above): '' if it can, else 'over',
            'player', 'nowhere' (not its own cell or one next to it, or out of its reach),
            'wall', 'hole', 'column', 'fixture', 'piece', 'fixed' (a bridge's or teleporter's
            cell), 'deep' (more than DEEP_MM of liquid stands there), 'bottom', 'unusable' (its
            weapon: see Items.isUnusable), 'hard' (it could do the ground no harm) or 'ap'. */
        digProblem: function(p, x, y) {
            const t = this.terrainAt(x, y),
                own = p && x === p.x && y === p.y,
                solid = this.floorSolidAt(x, y),
                m = this.mapAt(x, y) ?? this.gameMap,
                q = this.pieceAt(x, y);
            let retval = '';
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!own && !this.adjacent(p, {x, y})) {
                retval = 'nowhere';
            } else if (this.isWallRecord(t)) {
                retval = 'wall';
            } else if (this.isHoleRecord(t)) {
                retval = 'hole';
            } else if (this.columnOf(t)) {
                retval = 'column';
            } else if (this.gameMap.fixtures.get(this.key(x, y))) {
                retval = 'fixture'; // (known or not)
            } else if (q && q !== p) {
                retval = 'piece';
            } else if (!own && !this.inReach(p, x, y)) {
                retval = 'nowhere';
            } else if (this.world.fixedCells.has(this.key(x, y)) || !solid || t?.elevator || t?.plate) {
                retval = 'fixed';
            } else if ((this.liquidOn(x, y)?.mm ?? 0) > DEEP_MM) {
                retval = 'deep';
            } else if ((t?.top ?? 0) - 1 <= m.frame().bottom) {
                retval = 'bottom';
            } else if (this.isUnusable(p, this.equippedIn(p, 'weapon'))) {
                retval = 'unusable';
            } else if (this.digDamage(p, x, y)[1] <= 0) {
                retval = 'hard';
            } else if (!this.canAfford(p)) {
                retval = 'ap';
            }
            return retval;
        },
        
        /*  The damage piece p's blow at the ground at (x, y) would do, after its DR (and a
            digging tool's bonus: see above): [min, max]. */
        digDamage: function(p, x, y) {
            const solid = this.floorSolidAt(x, y);
            return solid ? this.rangeThrough(p, null, this.guardOf(solid.dr, p, null, this._floorAgainst(x, y))) : [0, 0];
        },
        
        /*  How likely (in %) piece p's blow at the ground at (x, y) is to hit (see
            Combat.hitChance: defense 0). */
        digHitChance: function(p, x, y) {return this.hitChance(p, {x, y}, {attack:null, defense:0, flank:0});},
        
        /*  How much of the block the ground at (x, y) is at, and of each block, is left to
            dig: {left, block} (HP). */
        digLeft: function(x, y) {
            const block = this.floorSolidAt(x, y)?.digHp ?? 0, t = this.terrainAt(x, y);
            return {left:t?.hp ?? block, block};
        },
        
        /*  Piece p digs the ground at (x, y), for an action, if it can (see digProblem): a
            hit roll, then its damage (see damageFloor), or a miss (a fumble's: see
            Combat.fumble). Returns whether it did. */
        playerDig: function(p, x, y) {
            return this.doAction(p, !this.digProblem(p, x, y), null, () => {
                const chance = this.digHitChance(p, x, y),
                    outcome = this.outcomeOf(rollD100(() => this.combatRoll()), chance, this.critOdds(p, null, chance));
                if (outcome === OUTCOME_MISS || outcome === OUTCOME_FUMBLE) {
                    this.fx(x, y, 'miss', '--miss', {bump:{from:p}});
                    if (outcome === OUTCOME_FUMBLE) this.fumble(p, null);
                } else {
                    if (outcome === OUTCOME_CRIT) this.fx(x, y, i18n('fx-crit'), '--dmg', {});
                    this.damageFloor(x, y, p, outcome === OUTCOME_CRIT);
                }
            });
        },
        
        /*  A blow by attacker at the ground at (x, y) that hits (crit: a critical hit): its
            damage, less its DR (see digDamage), digs it down a step for each digHp (see
            above), what's left over going on into the next, down to a step above its map's
            bottom; it knocks off its debris onto the cell (see Terrain.dropDebris). Returns
            how many steps it went down. */
        damageFloor: function(x, y, attacker, crit = false) {
            if (this.strikeSecret(x, y, attacker)) return 0; // (what's hidden under it: see Secrets.js)
            const solid = this.floorSolidAt(x, y),
                dmg = solid ? this.hitDamage(attacker, null, crit,
                    this.guardOf(solid.dr, attacker, null, this._floorAgainst(x, y))).total : 0;
            if (!(dmg > 0)) {
                this.fx(x, y, '0', '--miss', {bump:{from:attacker}});
                return 0;
            }
            const against = this._floorAgainst(x, y);
            this.fx(x, y, `-${dmg}`, '--dmg', {bump:{from:attacker}});
            const steps = this.lowerFloor(x, y, dmg);
            this.dropDebris(solid.material, {x, y, hp:(this.terrainAt(x, y)?.hp ?? 0) + steps}, dmg, attacker, false);
            // (What dug it wears: see Durability.js)
            this.wearWeapon(attacker, null, solid.dr, against);
            return steps;
        },
        
        /*  The ground at (x, y) loses dmg HP, down a step for each block of it gone (see
            damageFloor). A floor of ore with none left is its map's plain ground from there
            (see Veins.floorSpent); a slide isn't one any more (see Slides.js). Returns how many
            steps it went down. */
        lowerFloor: function(x, y, dmg) {
            const t = this.terrainAt(x, y), ore = !!this.oreOf(t),
                {bottom} = (this.mapAt(x, y) ?? this.gameMap).frame(),
                {left:had, block} = this.digLeft(x, y);
            let top = t?.top ?? 0, left = had - dmg, steps = 0, spent = false;
            while (left <= 0 && top - 1 > bottom && !spent) {
                top--;
                steps++;
                left += block;
                spent = ore && this.floorSpent(x, y, top);
            }
            if (left <= 0) left = block; // (at the bottom: it goes no further)
            this.rememberSeen(x, y);
            this.gameMap.terrain.set(this.key(x, y), this.makeTerrain(x, y, {
                ...t ?? {}, top, ...steps ? {slide:null} : {}, hp:spent ? null : left, mix:t ? t.mix : this.mixAt(x, y), ...spent ? {solid:null} : {}
            }));
            if (steps) {
                this.wakeAt(x, y);
                this.settle(x, y);
                this.settleAround(x, y);
                this.rampsRestOn(x, y);
            }
            return steps;
        },
        
        /*  The ground at (x, y) has gone down: each row of ramps next to it that no longer
            rests on both ends (see Fixtures.rampSupported) falls (see Fixtures.rampGone). */
        rampsRestOn: function(x, y) {
            for (const [nx, ny] of this.neighbors(x, y)) {
                const r = this.rampAt(nx, ny);
                if (!r || this.world.fixtures.get(this.key(nx, ny)) !== r) continue;
                const chain = this.rampChain(r);
                if (!this.rampSupported(chain)) {
                    for (const g of chain) if (this.world.fixtures.get(this.key(g.x, g.y)) === g) this.removeFixture(g, null);
                }
            }
        },
        
        // ---- Shoveling ----
        /*  What piece p's shovel lifts at once, in grams (see ItemKinds.js, tool): its
            weapon's, or 0 if it has none equipped. */
        shovelOf: function(p) {
            const it = p ? this.equippedIn(p, 'weapon') : null;
            return it && !this.isUnusable(p, it) && !this.isBroken(it) ? this.itemKind(it).tool?.shovel ?? 0 : 0;
        },
        
        /** @private The cells piece p could shovel from or onto: its own, and those next to
            it in its reach, not a wall or a hole. */
        _shovelCells: function(p) {
            return this.cellsAround(p, 'hand').filter(c => !this.isWall(c.x, c.y) && !this.isHole(c.x, c.y));
        },
        
        /*  The cells piece p could shovel from (see shovelProblem): with something lying on
            them its shovel can lift. */
        shovelSources: function(p) {
            const most = this.shovelOf(p);
            return most > 0 ? this._shovelCells(p).filter(c => this.lyingInReach(p, c.x, c.y).some(it => this.itemWeight(it) / it.count <= most)) : [];
        },
        
        /*  The cells piece p could shovel onto from (x, y) (see shovelProblem). */
        shovelTargets: function(p, x, y) {
            return this.shovelSources(p).some(c => c.x === x && c.y === y) ?
                this._shovelCells(p).filter(c => c.x !== x || c.y !== y) : [];
        },
        
        /*  Whether piece p could shovel anything now. */
        canShovel: function(p) {
            return this.canAct(p, 'shovelCost') && this.shovelSources(p).length > 0 && this._shovelCells(p).length > 1;
        },
        
        // (What shovelling costs: shovelCost, see Combat.js, ACTION_COSTS.)
        
        /*  Why piece p can't shovel from (x, y) onto (tx, ty) (see above): '' if it can,
            else 'over', 'player', 'noshovel' (it has none equipped), 'empty' (nothing there
            it can lift), 'nowhere' (either isn't a cell it can shovel, or they're the same)
            or 'ap'. */
        shovelProblem: function(p, x, y, tx, ty) {
            const cells = p?.owner === 'player' ? this._shovelCells(p) : [],
                has = (cx, cy) => cells.some(c => c.x === cx && c.y === cy);
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !this.shovelOf(p) ? 'noshovel' :
                !this.shovelSources(p).some(c => c.x === x && c.y === y) ? 'empty' :
                !has(tx, ty) || (x === tx && y === ty) ? 'nowhere' :
                !this.canAfford(p, this.shovelCost(p)) ? 'ap' : '';
        },
        
        /*  Piece p shovels what lies on (x, y) onto (tx, ty), if it can (see shovelProblem):
            as much as its shovel lifts, in the order it lies there (splitting a stack; what's
            heavier than what's left of that stays), left there (see Collect.js). Returns
            whether it did. */
        playerShovel: function(p, x, y, tx, ty) {
            return this.doAction(p, !this.shovelProblem(p, x, y, tx, ty), () => this.shovelCost(p), () => {
                const from = this.groundAt(x, y), to = this.groundAt(tx, ty, true), moved = [];
                let room = this.shovelOf(p);
                for (const it of [...this.lyingInReach(p, x, y)]) {
                    const each = this.itemWeight(it) / it.count,
                        n = Math.min(it.count, each > 0 ? Math.floor(room / each + 1e-9) : it.count);
                    if (n <= 0) continue;
                    const label = this.itemLabel(it, n), taken = this.takeOut(from, it, n);
                    taken.left = true;
                    for (const i of to.inventory.items) if (this.stacksWith(i, taken)) i.left = true;
                    this.addItem(to, taken, true);
                    moved.push(label);
                    room -= each * n;
                }
                this.tidyGround(x, y);
                this.fx(tx, ty, i18n('fx-shovel'), '--place-ink', {});
                this.logCombat({kind:'shovel', a:this.whoOf(p), what:moved.join(', ')});
            });
        }
    });
})(hc);
