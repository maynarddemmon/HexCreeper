/*  Slipping, and lying prone (Maynard, 12-12; a module included in Game).
    
    Slipping: a step onto a slick cell (a piece walking or crawling there, or advancing
    after a kill, or landing a jump: see Game.act, stepBy; Movement.jumpPiece) is a roll
    against the slipChance rule's chance (%), of the cell's slip (see slipAt) and the
    piece's stats (agility helps); failing it, the piece falls prone there (logged). A cell
    is slick with
        a film of liquid  at least the slipMinDepth rule's mm deep and no more than its
                          slipMaxDepth (deeper, a piece wades): its fluids' slip (see
                          Items.js), each by its share of the film;
        ice               a loose material with a slip (see ItemKinds.js) lying at least its
                          slipDepth deep (ice, 20 mm: the ice surface, not frost), its slip,
                          or with such a film on it too, its wetSlip;
    whichever's the more. Over a ramp's deck (a bridge), only what stands over it (see
    Swimming.liquidOn). A piece already prone doesn't slip. What it has on its feet can
    hold better (crampons: see gripOf), for dearer steps where there's no ice.
    
    Prone (the prone effect, which lasts till the piece stands up: see Effects.js):
        - it stands up (playerStandUp) for the standUpCost rule's action points, if
          there's room for it at its full height (see Terrain.roomFor); one of yours
          lies down (playerLayDown) for the layDownCost rule's, unless it would have to
          swim. The menu's Lay down and Stand up (Shift+L) toggle it.
        - it's the proneHeight rule's share as tall (see Characters.heightOf): it sees
          and reaches less, fits under lower ceilings, and is deeper in any liquid (it
          wades and swims sooner).
        - its attacks lose the proneAttackPenalty rule's accuracy (of its accuracy, as
          reachCrowdingPenalty, which it adds to), but those that can be made prone (a
          crossbow's: its attack's prone, see ItemKinds.js); see Combat.hitChance.
        - it's easier to hit in melee (the proneMeleeDefense rule's, added to its
          defense), and harder with a throw or a shot (proneRangedDefense's).
        - it can't jump (see Movement.jumpCells).
        - it steps as it would standing (it crawls), but a turn it does, it gets back the
          crawlAPRecovery rule's share of its recovery (crawled, saved with it: see
          Combat.recoverAp).
    An enemy that's prone stands up as its side's turn starts, if it has the points and
    the room (see standEnemiesUp). */
(pkg => {
    'use strict';
    
    const {EFFECT_PRONE, Parts, rollD100, clamp} = pkg,
        {I18N:{get:i18n}} = myt,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000;
    
    pkg.Prone = new JS.Module('Prone', {
        // ---- Slipping ----
        /*  How slick cell (x, y) is (see above): the chance (%, before the piece's stats)
            a step onto it slips, 0 for none. */
        slipAt: function(x, y) {
            const rules = this.gameMap.rules,
                liquid = this.liquidOn(x, y),
                // (On a slide, any film is: see Slides.js)
                film = !!liquid && (this.slideAt(x, y) ? liquid.mm >= pkg.slides.FILM : liquid.mm >= rules.slipMinDepth && liquid.mm <= rules.slipMaxDepth),
                ml = film ? Parts.total(liquid.fluids) : 0;
            let slip = film ? Object.entries(liquid.fluids)
                .reduce((n, [fluid, v]) => n + (pkg.items.get(fluid)?.slip ?? 0) * v / ml, 0) : 0;
            // (Ice: but not under a bridge, over it: see Swimming.liquidOn)
            if (!this.rampAt(x, y) && !(liquid && liquid.mm > rules.slipMaxDepth)) {
                for (const [part, v] of Object.entries(this.mixAt(x, y) ?? {})) {
                    const kind = pkg.items.get(part);
                    if (kind?.loose && kind.slip > 0 && v / PER_MM >= kind.slipDepth) {
                        slip = Math.max(slip, film ? kind.wetSlip : kind.slip);
                    }
                }
            }
            return slip;
        },
        
        /*  The chance (%) piece p slips stepping onto (x, y): the slipChance rule's, of its
            slip (see slipAt: slick, if it's known) and p's stats, times its grip's (see
            gripOf), rounded, from 0 to 100; 0 if it's prone already, or never slips (see
            Traits.js, sureFooted). */
        slipChanceAt: function(p, x, y, slick = null) {
            const slip = this.isProne(p) ? 0 : slick ?? this.slipAt(x, y);
            return slip > 0 && !this.traitHas(p, 'sureFooted') ? clamp(Math.round((this.rule('slipChance', {...this.statVars(p), slip}) || 0) * this.gripOf(p).slip), 0, 100) : 0;
        },
        
        /*  How piece p holds the ground, by what it wears (Maynard, 12-22: crampons; see
            ItemKinds.js, equip: grip), unless it's broken: {slip, moveCost}, each what all it
            wears multiplies its chance to slip, and what a step not onto ice costs it, by
            (1, with none). */
        gripOf: function(p) {
            let slip = 1, moveCost = 1;
            for (const it of p ? this.equipment(p) : []) {
                const grip = this.itemKind(it).equip?.grip;
                if (grip && !this.isBroken(it)) {
                    slip *= grip.slip;
                    moveCost *= grip.moveCost;
                }
            }
            return {slip, moveCost};
        },
        
        /*  What a step onto (x, y) costs a piece with grip (see gripOf) times as much for it:
            its moveCost, but 1 onto ice (a surface that's icy), if it isn't under a bridge. */
        gripCost: function(grip, x, y) {
            return grip.moveCost !== 1 && !(this.surfaceAt(x, y)?.icy && !this.rampAt(x, y)) ? grip.moveCost : 1;
        },
        
        /*  Piece p has just stepped where it is (not prone before: see stepped): a roll
            against its chance to slip there (see slipChanceAt); failing it, it falls prone,
            shown and logged. Returns whether it slipped. */
        slipStep: function(p) {
            const chance = this.slipChanceAt(p, p.x, p.y);
            if (!(chance > 0)) return false;
            const roll = rollD100(() => this.combatRoll());
            if (roll > chance) return false;
            this.goProne(p);
            this.fx(p.x, p.y, i18n('fx-slipped'), '--miss', {});
            this.logCombat({kind:'slip', a:this.whoOf(p), on:this.surfaceAt(p.x, p.y)?.name ?? '', roll, chance});
            return true;
        },
        
        /*  The pieces of moves ([[id, x, y]]: see Game.act) have just stepped there; those
            prone (by id) were before: each of those has crawled this turn (see
            Combat.recoverAp), and each of the rest may slip (see slipStep); what's sharp
            where each is now cuts it (see Heat.cutStep); and then what's near notices it (a
            crystal: see Discharges.steppedNear). */
        stepped: function(moves, prone) {
            for (const [id] of moves) {
                const q = this.pieces.get(id);
                if (!q) continue;
                if (prone.has(id)) {
                    q.crawled = true;
                } else {
                    this.slipStep(q);
                }
                this.cutStep(q);
                this.burnStep(q);
            }
            for (const [id] of moves) {
                const q = this.pieces.get(id);
                if (q) this.steppedNear(q);
            }
        },
        
        /*  The ids of the pieces of moves ([[id, x, y]]) that are prone (see stepped). */
        proneOf: function(moves) {
            return new Set(moves.map(([id]) => id).filter(id => this.isProne(this.pieces.get(id))));
        },
        
        // ---- Prone ----
        /*  Whether piece p is lying prone. */
        isProne: function(p) {return !!p && !!this.effectOn(p, EFFECT_PRONE);},
        
        /*  Piece p falls, or lies, prone (see above). */
        goProne: function(p) {
            this.breakRest(p); // (as being moved does: see Needs.js)
            this.addEffect(p, EFFECT_PRONE);
        },
        
        /*  Piece p stands up (see above). */
        standUp: function(p) {this.removeEffect(p, EFFECT_PRONE);},
        
        /*  What a prone piece's height is, as a share of its full height: the proneHeight
            rule's (see Characters.heightOf). */
        proneShare: function() {return clamp(this.gameMap?.rules.proneHeight ?? 1, 0.05, 1);},
        
        /*  Whether piece p has room to stand up where it is (at its full height: see
            Terrain.headroomAt). */
        roomToStand: function(p) {return this.headroomAt(p.x, p.y) >= this.standingHeightOf(p) - 1e-9;},
        
        // (What standing up and lying down cost: standUpCost and layDownCost, see
        // Combat.ACTION_COSTS)
        
        /*  Why piece p can't stand up, or lie down, now (whichever it would: see above): ''
            if it can, else 'over', 'player', 'ap', 'room' (prone, under too low a ceiling
            to stand) or 'deep' (it would have to swim, lying down). */
        proneProblem: function(p) {
            const prone = this.isProne(p);
            let retval = '';
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!this.canAfford(p, prone ? this.standUpCost(p) : this.layDownCost(p))) {
                retval = 'ap';
            } else if (prone && !this.roomToStand(p)) {
                retval = 'room';
            } else if (!prone && this.mustSwim(p.x, p.y, this.standingHeightOf(p) * this.proneShare())) {
                retval = 'deep';
            }
            return retval;
        },
        
        /*  Whether piece p can stand up, or lie down, now (see proneProblem). */
        canToggleProne: function(p) {return !this.proneProblem(p);},
        
        /*  Your piece p stands up if it's prone, else lies down (see above), for what that
            costs, if it can. Returns whether it did. */
        playerToggleProne: function(p) {
            const prone = this.isProne(p);
            return this.doAction(p, this.canToggleProne(p), () => prone ? this.standUpCost(p) : this.layDownCost(p), () => {
                if (prone) {
                    this.standUp(p);
                } else {
                    this.goProne(p);
                }
                this.fx(p.x, p.y, i18n(prone ? 'fx-stood-up' : 'fx-lay-down'), '--place-ink', {});
            });
        },
        
        /*  As the enemies' turn starts, each enemy prone (on the current map) stands up, if
            it has the points and the room (see above), unless it's better off lying there
            (see keepsProne). */
        standEnemiesUp: function() {
            for (const e of this.piecesOf('enemy')) {
                const cost = this.standUpCost(e);
                if (this.isProne(e) && !this.keepsProne(e) && this.canAfford(e, cost) && this.roomToStand(e)) {
                    this.spend(e, cost);
                    this.standUp(e);
                }
            }
        },
        
        /*  Whether enemy e, prone, is better off lying there (Maynard, 12-12): it shoots
            what can be shot prone (a crossbow: see proneAttackAdj) and has ammo for it (see
            Attacks.findAmmo), and none of your pieces is within 2 steps of it (to strike it
            prone next turn): lying down, it's harder to shoot (see proneDefenseAdj). */
        keepsProne: function(e) {
            const ranged = this.weaponAttacks(e).ranged;
            return !!ranged?.prone && !!this.findAmmo(e, ranged.ammo ?? []) &&
                !this.piecesOf('player').some(p => this.cellDist(p, e) <= 2);
        },
        
        // ---- In combat ----
        /*  What attacker a loses in accuracy attacking from prone with attack (see
            Attacks.attackOption; melee if none): the proneAttackPenalty rule's, of skill (its
            accuracy otherwise); 0 if it isn't prone, or the attack can be made prone (its
            prone: a crossbow's, see ItemKinds.js). */
        proneAttackAdj: function(a, attack, skill) {
            // (An attack of its own, a howl: as well lying down; Maynard, 12-23)
            if (!this.isProne(a) || attack?.kind === 'innate') return 0;
            const kind = attack?.kind ?? 'melee',
                spec = kind === 'thrown' ? this.itemKind(attack.item)?.equip?.attacks?.thrown : this.weaponAttacks(a)[kind];
            return spec?.prone ? 0 : this.rule('proneAttackPenalty', {skill}) || 0;
        },
        
        /*  What lying prone adds to piece d's defense against attack (see
            Attacks.attackOption; melee if none): the proneMeleeDefense rule's against
            melee, proneRangedDefense's against a throw or a shot; 0 if it isn't prone. */
        proneDefenseAdj: function(d, attack) {
            if (!this.isProne(d)) return 0;
            const rules = this.gameMap.rules;
            return ((attack?.kind ?? 'melee') === 'melee' ? rules.proneMeleeDefense : rules.proneRangedDefense) || 0;
        }
    });
})(hc);
