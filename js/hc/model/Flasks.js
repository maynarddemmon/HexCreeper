/*  Fluid sources, and flasks: the liquid a piece of yours can get at, on its cell or
    next to it (what lies there, a font's), and filling what holds fluids from it, or
    pouring that out (a module included in Game). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        // How deep (mm) the liquid lying on a cell must be to fill a flask from it, and to
        // drink from it (Maynard, 12-22: it took 10 too; see fluidAt)
        SOURCE_DEPTH = 10,
        DRINK_DEPTH = 1;
    
    pkg.Flasks = new JS.Module('Flasks', {
        /*  The liquid at (x, y): what a fixture you know of there holds (a font: see
            Fixtures.js, holds), any of it; else the fluids of what lies there (see
            Terrain.mixAt: a stream's water, a pool's, or a lava pool's lava, a hole's), not
            its loose materials, if they're deep enough for use: 'fill' (SOURCE_DEPTH), 'drink'
            (DRINK_DEPTH; but mud, or what else soaks up what's on it, SOURCE_DEPTH), or
            'soak' (a milliliter: see Absorbents.js): {name (the fixture's, or the
            surface's: see Terrain.surfaceAt), shares (of each fluid, {fluid:share}), ml (how
            much there is), fixture (the fixture, or null), shallow (whether it's too thin
            to fill a flask from), film (whether it's too thin to drink from too: only to
            soak up)}; else null. With ground, only what lies there, a font or not
            (Maynard, 12-22: under it, there was no getting at its ground). */
        fluidAt: function(x, y, use = 'fill', ground = false) {
            const f = ground ? null : this.fixtureAt(x, y),
                held = f && this.fixtureType(f).holds ? Object.entries(f.liquid ?? {}).filter(([, v]) => v > 0) : null,
                fluids = held ?? Object.entries(this.mixAt(x, y) ?? {}).filter(([part]) => !pkg.items.get(part)?.loose),
                ml = fluids.reduce((n, [, v]) => n + v, 0),
                // (None on a wall)
                surface = held ? null : this.surfaceAt(x, y),
                shallow = !held && ml < SOURCE_DEPTH * PER_MM,
                film = shallow && (surface?.absorbs || ml < DRINK_DEPTH * PER_MM);
            return ml < 1 || (use === 'fill' && shallow) || (use === 'drink' && film) ? null : {
                name:held ? this.fixtureType(f).name : surface.name,
                shares:Object.fromEntries(fluids.map(([part, v]) => [part, v / ml])), ml, fixture:held ? f : null,
                shallow, film
            };
        },
        
        /*  Takes up to ml mL from the fluid source source (see fluidSources): what its
            fixture holds, else what lies there (see Terrain.takeFluids). Returns what was
            taken, {fluid:mL}. */
        takeSource: function({x, y, fixture}, ml) {
            return fixture ? this.takeHeld(fixture, ml) : this.takeFluids(x, y, ml);
        },
        
        /*  Whether there's a fixture you know of at (x, y) that holds a liquid (a font,
            full or not), so that what lies on the ground there is another source than it. */
        holdsAt: function(x, y) {
            const f = this.fixtureAt(x, y);
            return !!f && !!this.fixtureType(f).holds;
        },
        
        /*  The fluids piece p can get at: on its cell and next to it, in reach (see
            Terrain.reachOf), each {ref ('source:x,y'; 'under:x,y', what lies on the ground
            by a font), x, y, dir (as reachHolders'), surface,
            shares, ml, shallow, film} (see fluidAt): those deep enough for use ('fill',
            'drink' or 'soak'). */
        fluidSources: function(p, use = 'fill') {
            const out = [];
            for (const [dir, [x, y]] of [[-1, [p.x, p.y]], ...this.neighbors(p.x, p.y).map((c, i) => [i, c])]) {
                const at = this.inReach(p, x, y) ? this.fluidAt(x, y, use) : null;
                if (at) out.push({ref:'source:' + x + ',' + y, x, y, dir, ...at});
                const under = this.holdsAt(x, y) && this.inReach(p, x, y) ? this.fluidAt(x, y, use, true) : null;
                if (under) out.push({ref:'under:' + x + ',' + y, x, y, dir, ...under});
            }
            return out;
        },
        
        /*  The fluid sources piece p could fill item id from (see fluidSources): those in
            reach whose liquid would go in it (see addProblem), [] if none (or it isn't in
            reach). */
        fillSources: function(p, id) {
            const item = p?.owner === 'player' ? this.reachItem(p, id)?.item : null,
                fits = s => !this.addProblem(item, this.liquidOfShares(s.shares, 1), 1);
            return item ? this.fluidSources(p).filter(fits) : [];
        },
        
        /** @private The fluid source piece p would fill item from: the one ref names (see
            fluidSources), or without one the first whose liquid would go in it (see
            addProblem), else the first; or null if there's none in reach. */
        _fillSource: function(p, item, ref = null) {
            const sources = this.fluidSources(p);
            return ref ? sources.find(s => s.ref === ref) ?? null :
                sources.find(s => !this.addProblem(item, this.liquidOfShares(s.shares, 1), 1)) ?? sources[0] ?? null;
        },
        
        /*  Why piece p can't fill item id (a flask: something that holds fluids, that it can
            get at) from the fluid source ref names, or one it can get at (see _fillSource):
            '' if it can (with at least a milliliter), else 'over', 'player', 'missing',
            'unfillable' (it doesn't hold fluids), 'dry' (there's no source in reach, or none
            such), 'ap' (the fillCost rule's), or why the liquid doesn't fit (see addProblem). */
        fillProblem: function(p, id, ref = null) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                source = found ? this._fillSource(p, found.item, ref) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!this.itemKind(found.item).inventory?.fluids) {
                retval = 'unfillable';
            } else if (!source) {
                retval = 'dry';
            } else if (!this.canAfford(p, this.fillCost(p))) {
                retval = 'ap';
            } else {
                retval = this.addProblem(found.item, this.liquidOfShares(source.shares, 1), 1);
            }
            return retval;
        },
        
        /*  Why piece p can't pour out what's in item id (a flask, or a liquid, that it can
            get at: see consumeTarget) on cell (x, y), its own or one next to it, or without
            one, on any of them (see pourTargets): '' if it can, else 'over', 'player',
            'missing', 'empty' (no liquid: a flask with nothing in it), 'ap' (the pourCost
            rule's), 'nowhere' (a wall, or out of its reach) or 'unmixable' (it, or what's
            there, has a fluid that doesn't mix: lava; without a cell, wherever it could). */
        pourProblem: function(p, id, x = null, y = null) {
            const found = p?.owner === 'player' ? this.consumeTarget(p, id) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!this.isLiquid(found.item)) {
                retval = 'empty';
            } else if (!this.canAfford(p, this.pourCost(p))) {
                retval = 'ap';
            } else if (x === null) {
                const whys = this.cellsAround(p, 'down').map(c => this.pourAtProblem(c.x, c.y, found.item));
                retval = whys.includes('') ? '' : whys.includes('unmixable') ? 'unmixable' : 'nowhere';
            } else {
                const near = this.cellsAround(p, 'down').some(c => c.x === x && c.y === y);
                retval = near ? this.pourAtProblem(x, y, found.item) : 'nowhere';
            }
            return retval;
        },
        
        /*  Why liquid it can't be poured out on cell (x, y): 'nowhere' (a wall),
            'unmixable' (see mixProblem) or ''; on lava, or lava on anything, it goes (and boils
            away: Maynard, 12-23, see Liquids.sear). A hole holds it, as open ground does. (The
            cells a piece can pour on: its own, then those next to it, but not one too high
            to reach, see Terrain.cellsAround, 'down'.) */
        pourAtProblem: function(x, y, it) {
            const there = this.mixAt(x, y);
            const sears = [there ?? {}, it.parts ?? {}].some(parts => Object.keys(parts).some(f => parts[f] > 0 && pkg.items.get(f)?.sears));
            return !there ? 'nowhere' : sears ? '' : this.mixProblem({parts:there}, it, []) === 'unmixable' ? 'unmixable' : '';
        },
        
        /*  Why piece p can't pour what's in item id (a flask, that it can get at) into
            another, ref (an item's id: something else that holds fluids, that it can get
            at), as a transfer of it is (see Reach.playerTransfer; Maynard, 12-13: "Pour
            into..."): '' if it can (as much as fits), else 'missing', 'empty' (nothing in
            it), 'there' (into itself), or why it can't be transferred (see moveProblem). */
        pourIntoProblem: function(p, id, ref) {
            const flask = p?.owner === 'player' ? this.reachItem(p, id)?.item : null,
                liquid = flask ? this.liquidIn(flask) : null;
            return !flask ? 'missing' : !liquid ? 'empty' : ref === id ? 'there' :
                this.transferProblem(p, liquid.id, ref);
        },
        
        /*  What piece p could pour what's in item id into (see pourIntoProblem): the flasks
            it can get at (see Absorbents._flasksInReach; not your other pieces'). */
        pourIntoTargets: function(p, id) {
            return this._flasksInReach(p).filter(f => f.id !== id && !this.pourIntoProblem(p, id, f.id));
        },
        
        /*  Piece p pours what's in item id into item ref (see pourIntoProblem): a transfer
            of it, as much as fits (with ml, no more than that many milliliters: Maynard,
            12-19, see Verbs.js), for the transferCost rule's action points, if it can.
            Returns whether it did. */
        playerPourInto: function(p, id, ref, ml = null) {
            return !this.pourIntoProblem(p, id, ref) &&
                this.playerTransfer(p, this.liquidIn(this.reachItem(p, id).item).id, ref, ml ?? undefined);
        },
        
        /*  The cells piece p could pour out what's in item id on (see pourProblem), its own
            first: [{x, y}]. */
        pourTargets: function(p, id) {
            const it = this.pourProblem(p, id) ? null : this.consumeTarget(p, id).item;
            return it ? this.cellsAround(p, 'down').filter(c => !this.pourAtProblem(c.x, c.y, it)) : [];
        },
        
        /*  Piece p pours out all of what's in item id (see pourProblem; with ml, no more
            than that many milliliters of it: Maynard, 12-19, see Verbs.js) on cell (x, y),
            its own or one next to it, where it joins what lies there (see Terrain.addToMix),
            for the pourCost rule's action points, if it can (but what a fixture there takes
            in, unless it's the ground there it's poured on, ground: see Fixtures.offerAt).
            Returns whether it did. */
        playerPour: function(p, id, x, y, ml = null, ground = false) {
            const ok = Number.isInteger(x) && Number.isInteger(y) && !this.pourProblem(p, id, x, y);
            return this.doAction(p, ok, () => this.pourCost(p), () => {
                const {item, holder} = this.consumeTarget(p, id),
                    out = this.takeOut(holder, item, Math.max(1, Math.min(item.count, ml ?? item.count)));
                this.fx(x, y, i18n('fx-pour', this.itemLabel(out)), '--place-ink', {});
                this.addToMix(x, y, ground ? out.parts : this.offerAt(x, y, out.parts));
                this.tidyAround(p);
            });
        },
        
        /*  Piece p fills item id from the fluid source ref names, or one in reach (see
            _fillSource), as full as it'll go (with ml, with no more than that many
            milliliters: Maynard, 12-19, see Verbs.js), for the fillCost rule's action
            points, if it can (see fillProblem): what it takes is gone from there (see
            Terrain.takeFluids). What's in it already mixes with what's put in. Returns
            whether it did. */
        playerFill: function(p, id, ref = null, ml = null) {
            return this.doAction(p, !this.fillProblem(p, id, ref), () => this.fillCost(p), () => {
                const {item} = this.reachItem(p, id),
                    source = this._fillSource(p, item, ref), {shares} = source,
                    room = this.fitCount(item, this.liquidOfShares(shares, 1e9)),
                    parts = this.takeSource(source, Math.max(1, Math.min(room, ml ?? room))),
                    added = {id:this.nextItemId++, kind:pkg.liquids.LIQUID, parts, count:pkg.Parts.total(parts)};
                this.fx(p.x, p.y, i18n('fx-fill', this.itemLabel(item), this.itemLabel(added)), '--heal', {});
                this.addItem(item, added, true);
            });
        }
    });
})(hc);
