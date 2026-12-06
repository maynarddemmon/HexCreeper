/*  Link trees (a module included in Game): ranks, the group below a piece, placing a
    new piece linked to one of yours, how a heal's surplus flows along links, and detaching
    and attaching. */
(pkg => {
    'use strict';
    
    const {
        COST_VARS,
        attrs:{evaluate}
    } = pkg;
    
    pkg.Links = new JS.Module('Links', {
        // ---- Rank ----
        // rank = max(base, 1 + min(two highest child ranks)), missing children count as 0.
        // Worked out from the links. It sets how XP is shared (see Skills.awardXp); HP,
        // moves and costs come from level (see Combat.js).
        recomputeRanks: function() {
            const all = [...this.pieces.values()],
                kids = new Map(all.map(p => [p.id, []]));
            for (const p of all) {
                if (p.parentId && kids.has(p.parentId)) kids.get(p.parentId).push(p);
            }
            const memo = new Map(),
                rankOf = p => {
                    if (memo.has(p.id)) return memo.get(p.id);
                    const rs = kids.get(p.id).map(rankOf).sort((a, b) => b - a);
                    const r = Math.max(this.gameMap.rules.rankBase, 1 + Math.min(rs[0] || 0, rs[1] || 0));
                    memo.set(p.id, r);
                    return r;
                };
            for (const p of all) p.rank = rankOf(p);
        },
        
        // Placing costs more the more levels your pieces have between them.
        placeCost: function() {return Math.max(0, this.costRule('placeCost'));},
        
        // The piece plus everything linked below it.
        group: function(p) {
            const out = [p];
            for (let i = 0; i < out.length; i++) out.push(...this.children(out[i]));
            return out;
        },
        
        // ---- Placing linked pieces ----
        canAffordPlace: function() {return this.goldHeld() >= this.placeCost();},
        
        /*  A cost rule's formula (placeCost: see Settings.js), of your
            core's level, your highest and your pieces' levels together, rounded down. */
        costRule: function(rule) {
            return Math.floor(evaluate(this.gameMap.rules[rule], COST_VARS,
                {coreLevel:this.coreLevel(), maxLevel:this.maxLevel(), levels:this.totalLevels()})) || 0;
        },
        // Empty cells adjacent to at least one player piece.
        // Empty cells a piece could be placed on: next to any of your pieces, or with from
        // given, next to that piece; with room for it (of your core's species: see
        // Terrain.roomFor).
        placeCells: function(from = null) {
            const seen = new Set(),
                out = [],
                core = this.getPlayerCore();
            for (const p of from ? [from] : this.piecesOf('player')) {
                for (const [x, y] of this.neighbors(p.x, p.y)) {
                    const k = this.key(x, y);
                    if (seen.has(k) || !this.isOpen(x, y) || this.pieceAt(x, y) || this.isHarm(x, y) ||
                        (core && !this.roomFor(core, x, y))) {
                        continue;
                    }
                    seen.add(k);
                    out.push({x, y});
                }
            }
            return out;
        },
        
        // Player pieces a new piece at (x, y) could link to.
        
        playerPlace: function(x, y, parent) {
            if (this.over || !this.canAffordPlace()) return false;
            const core = this.getPlayerCore();
            if (!this.isOpen(x, y) || this.pieceAt(x, y) || !parent || parent.owner !== 'player' ||
                !this.adjacent(parent, {x, y}) || (core && !this.roomFor(core, x, y))) {
                return false;
            }
            const cost = this.placeCost();
            // (From what parent carries first: see Items.spendGold.)
            this.spendGold(cost, parent);
            const p = this.addPiece('core', 'player', x, y, parent.id);
            // (Of your core's species and backgrounds.)
            if (core) this.giveProfile(p, undefined, core.species, core.backgrounds);
            this.piecesPlaced++;
            this.recomputeRanks();
            this.setHp(p, Infinity);
            this.fx(x, y, `-${cost} gold`, '--place-ink', { spawn: true });
            // (Put through a bridge into another map: the maps bridged to it are in play now)
            if (p.mapId !== parent.mapId) this.makeBridged();
            this.landOnFixtures([p]);
            this.piecesMoved();
            this.afterPlayerAction();
            return true;
        },
        
        // ---- Heal flow ----
        // Heal units (from a heal tile: HP points) heal the piece first, as many as it
        // takes (a unit topping up a part of a point is used up); any surplus flows along
        // links: up to the nearest damaged ancestor, or down toward the most damaged
        // child, a unit at a time. Units alternate up / down, starting up (so with two
        // spare units one goes up and one goes down). Returns how many were used: the
        // rest find nobody to heal.
        applyHeal: function(piece, units) {
            const given = units,
                self = Math.min(units, Math.ceil(this.hpDeficit(piece)));
            if (self > 0) {
                const n = this.heal(piece, self);
                units -= self;
                if (n) this.fx(piece.x, piece.y, `+${n} HP`, '--heal', {delay: 60});
            }
            let up = true;
            while (units > 0) {
                const t = up ? (this.healTargetUp(piece) || this.healTargetDown(piece))
                    : (this.healTargetDown(piece) || this.healTargetUp(piece));
                if (!t) break;
                const n = this.heal(t, 1);
                units -= 1;
                up = !up;
                if (n) this.fx(t.x, t.y, `+${n} HP`, '--heal', {delay: 160});
            }
            return given - units;
        },
        
        // How much HP piece p is short of its max, in points.
        hpDeficit: function(p) {return this.maxHpOf(p) - this.hpOf(p);},
        
        // Nearest damaged ancestor.
        healTargetUp: function(p) {
            for (let a = this.parent(p); a; a = this.parent(a)) {
                if (this.isHurt(a)) return a;
            }
            return null;
        },
        
        // Walk down: heal the most damaged child; if no child is damaged, follow the
        // child whose branch has the most missing HP.
        healTargetDown: function(p) {
            let cur = p;
            for (;;) {
                const kids = this.children(cur);
                if (!kids.length) return null;
                const deficit = k => this.hpDeficit(k);
                const damaged = kids.filter(k => deficit(k) > 0);
                if (damaged.length) {
                    return damaged.reduce((a, b) => deficit(b) > deficit(a) ? b : a);
                }
                const branch = k => this.group(k).reduce((sum, g) => sum + deficit(g), 0);
                const best = kids.reduce((a, b) => branch(b) > branch(a) ? b : a);
                if (branch(best) === 0) return null;
                cur = best;
            }
        },
        
        // ---- Detach and attach ----
        // A piece other than the core can be detached from its parent, however far apart
        // they are, or, with no parent, attached to an adjacent piece of yours (in any
        // group, but not one linked below it, which would make a loop). Either is an
        // action, for the piece's action points. Ranks change to suit: a detached piece
        // keeps its own, but what it was linked to may drop. Only player pieces can do
        // either.
        canDetach: function(p) {
            return !this.over && p?.owner === 'player' && p.id !== this.playerCoreId && !!p.parentId && this.canMove(p);
        },
        attachTargets: function(p) {
            let targets = [];
            if (!this.over && p?.owner === 'player' && p.id !== this.playerCoreId && !p.parentId && this.canMove(p)) {
                const below = new Set(this.group(p).map(g => g.id));
                targets = this.piecesOf('player').filter(t => !below.has(t.id) && this.adjacent(t, p));
            }
            return targets;
        },
        canAttach: function(p) {return this.attachTargets(p).length > 0;},
        playerDetach: function(p) {
            let done = false;
            if (this.canDetach(p)) {
                p.parentId = null;
                this.afterLinkChange(p, 'detached');
                done = true;
            }
            return done;
        },
        playerAttach: function(p, target) {
            let done = false;
            if (this.attachTargets(p).includes(target)) {
                p.parentId = target.id;
                this.afterLinkChange(p, 'attached');
                done = true;
            }
            return done;
        },
        afterLinkChange: function(p, text) {
            this.spend(p);
            this.recomputeRanks();
            this.fx(p.x, p.y, text, '--place-ink', {});
            this.afterPlayerAction();
        }
    });
})(hc);
