/*  Prayer (Maynard, 12-20; a module included in Game). Anyone can pray, to a god they
    name: one of the gods (data/gods.json5, pkg.gods: the Aetherion's supreme beings, their
    power, alignment and domains). It takes the prayCost rule's action points (1), and the
    piece goes on focusing for the prayFocusTurns rule's turns (5), its fatigue going down
    the focusingEffectFatigue rule's points more each turn (see Needs.tickNeeds). For now,
    what a prayer does is open altars: other uses of it are to come.
    
    An altar (a fixture kind with a portal: see Fixtures.js) has its god (f.god) and what it
    opens onto (f.to, {map, place}: the altar at that place on that map), from its map's file
    (see parsePlacedFixtures). It's sanctified (its state's sanctified) by an offering (its
    portal's sanctify: the altar, 50 mL of blood, poured or wrung out over it: see
    Fixtures.offerAt), or from the start (the undercroft's, never defiled). A piece next to
    one that prays to its god, sanctified, opens it (its state's open) for its portal's
    turns (rolled: 25 to 50), till f.openUntil (on the schedule: 'altar-close'). While it's
    open, a step of a piece of yours into it goes through it, as into a teleporter (see
    Movement.teleportStep, portalAt), alone, to beside the altar it opens onto, if that one's
    sanctified too (one on a map not in play yet, as its file says it starts); if it isn't,
    there's no way through, and prayed at, it says so and doesn't open (Maynard, 12-26).
    Prayed at unsanctified, it says it's defiled, and nothing opens. The undercroft,
    under the town, has an altar for each of the caverns' (one per destination: a hub), so
    any two altars, both sanctified, are two steps apart. A sanctified altar glows in its
    god's color, brighter open, and hardly past itself while there's no way through it
    (Maynard, 12-26: to see which can be opened, in the undercroft); a defiled one a restless,
    sickly green (its kind's glow: see Fixtures.glowOf; Maynard, 12-22). */
(pkg => {
    'use strict';
    
    const {Subtypes, rollBetween, check, EFFECT_FOCUSING} = pkg,
        {I18N:{get:i18n}} = myt,
        
        // What a god can be (see data/gods.json5)
        POWERS = ['primary', 'major', 'minor', 'tertiary'],
        ORDERS = ['order', 'chaordic', 'chaos'],
        ETHOSES = ['good', 'evil', 'neutral'],
        
        // (Text: see Check.js)
        isText = v => typeof v === 'string' && !!v;
    
    pkg.gods = new Subtypes('god', (g, id, at = check.problems()) => at.all(g, [
        ['power', POWERS.includes(g.power), 'should be one of ' + POWERS.join(', ')],
        ['order', ORDERS.includes(g.order), 'should be one of ' + ORDERS.join(', ')],
        ['ethos', ETHOSES.includes(g.ethos), 'should be one of ' + ETHOSES.join(', ')],
        ['color', g.color === undefined || isText(g.color), 'should be a CSS color'],
        ['locus', g.locus === undefined || isText(g.locus), 'should be text'],
        ['origin', g.origin === undefined || isText(g.origin), 'should be text'],
        ['domains', g.domains === undefined || (Array.isArray(g.domains) && g.domains.every(isText)), 'should be a list of text'],
        ['known', g.known === undefined || typeof g.known === 'boolean', 'should be true or false']
    ]) ? {
        power:g.power, order:g.order, ethos:g.ethos, color:g.color ?? '#ffffff', locus:g.locus ?? '', origin:g.origin ?? '',
        domains:[...g.domains ?? []], known:g.known === true
    } : null);
    
    pkg.Prayer = new JS.Module('Prayer', {
        /*  Fixture f's name: its kind's, or an altar's with its god's ("Altar of Charthex"). */
        fixtureName: function(f) {
            const kind = this.fixtureType(f), god = kind.portal && f.god ? pkg.gods.get(f.god) : null;
            return god ? i18n('altar-of', kind.name, god.name) : kind.name;
        },
        
        /*  Whether fixture f is an altar (see above). */
        isAltar: function(f) {return !!f && !!this.fixtureType(f).portal;},
        
        /*  The altars you know of next to piece p (in reach: see Terrain.inReach). */
        altarsBy: function(p) {
            return this.neighbors(p.x, p.y).map(([x, y]) => this.fixtureAt(x, y))
                .filter(f => this.isAltar(f) && this.inReach(p, f.x, f.y));
        },
        
        /*  The gods piece p can pray to (their ids), in order: those of the altars next to
            it, then of every other altar you know of on the maps in play, then those
            everyone knows (see data/gods.json5: known). */
        prayGods: function(p) {
            const near = p ? this.altarsBy(p).map(f => f.god) : [],
                seen = [...this.world.fixtures.values()].filter(f => this.isAltar(f) && f.revealedAt != null).map(f => f.god),
                known = pkg.gods.list().filter(g => g.known).map(g => g.id);
            return [...new Set([...near, ...seen, ...known])].filter(id => id && pkg.gods.get(id));
        },
        
        /*  Why piece p can't pray to god (its id): '' if it can, else 'over', 'player' (not
            yours), 'ap' (not the points: see Combat.canAct) or 'god' (no such god). */
        prayProblem: function(p, god) {
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !this.canAct(p, 'prayCost') ? 'ap' :
                god !== undefined && !pkg.gods.get(god) ? 'god' : '';
        },
        canPray: function(p) {return !this.prayProblem(p);},
        
        /*  Piece p of yours prays to god (its id), if it can (see prayProblem), for the
            prayCost rule's points: it's focusing (see above), and the altars next to it of
            that god open, if they're sanctified (see openAltar; one that isn't says it's
            defiled) and the ones they open onto are (else it says so: see hasWay). Returns
            whether it prayed. */
        playerPray: function(p, god) {
            return this.doAction(p, !this.prayProblem(p, god) && !!pkg.gods.get(god), () => this.prayCost(p), () => {
                this.addEffect(p, EFFECT_FOCUSING, Math.max(1, Math.floor(this.gameMap.rules.prayFocusTurns)));
                const name = pkg.gods.get(god).name;
                this.fx(p.x, p.y, i18n('fx-pray', name), '--place-ink', {});
                this.logCombat({kind:'pray', a:this.whoOf(p), god:name});
                for (const f of this.altarsBy(p).filter(a => a.god === god)) {
                    if (f.state?.sanctified && this.hasWay(f)) {
                        this.openAltar(f);
                    } else {
                        this.fx(f.x, f.y, i18n(f.state?.sanctified ? 'fx-altar-closed-far' : 'fx-altar-defiled'), '--miss', {delay:300});
                    }
                }
            });
        },
        
        /*  Altar f opens (see above), for its portal's turns, or longer if it's open already:
            on the schedule to close then. */
        openAltar: function(f) {
            const {min, max} = this.fixtureType(f).portal.turns,
                until = this.turn + rollBetween(min, max);
            this.rememberFixture(f.x, f.y);
            f.state = {...f.state, open:true};
            f.openUntil = Math.max(f.openUntil ?? 0, until);
            this.schedule('altar-close', f);
            this.world.changed(); // (drawn and named open: see World.version)
            this.fx(f.x, f.y, i18n('fx-altar-open'), '--place-ink', {delay:300});
            this.logCombat({kind:'altar-open', a:null, altar:this.fixtureName(f)});
        },
        
        /*  How many more turns altar f is open: 0 if it's shut. */
        altarTurnsLeft: function(f) {
            return f?.state?.open && Number.isFinite(f.openUntil) ? Math.max(0, f.openUntil - this.turn) : 0;
        },
        
        /*  The open altar on (x, y), as a teleporter (see Teleporters.js and
            Movement.teleportStep): {x, y, mapId, to, carries:'alone', on:true, altar} (its
            map the cell's; altar, it); or null if there's none. */
        portalAt: function(x, y) {
            const f = this.fixtureAt(x, y);
            return this.isAltar(f) && f.state?.open && f.to ?
                {x, y, mapId:(this.mapAt(x, y) ?? this.gameMap).id, to:f.to, carries:'alone', on:true, altar:f} : null;
        },
        
        /*  Whether there's a way through altar f, once it's open: the altar it opens onto is
            sanctified (see farSanctified), or it isn't said to open onto any. */
        hasWay: function(f) {return !f.to || this.farSanctified(f);},
        
        /*  Whether the altar that open altar t (see portalAt) opens onto is sanctified: on
            its map, if that's in play; else as its map's file says it starts (see
            parsePlacedFixtures). */
        farSanctified: function(t) {
            const m = this.maps.get(t.to.map);
            if (m) {
                const c = m.placeOf(t.to.place),
                    f = c ? this.world.fixtures.get(this.key(c.x, c.y)) : null;
                return this.isAltar(f) && !!f.state?.sanctified;
            }
            const def = this.mapDefs?.[t.to.map] ?? (this.mapDef?.id === t.to.map ? this.mapDef : null);
            return !!def?.fixtures?.some(pf => pf.place === t.to.place && pkg.fixtures.get(pf.fixture)?.portal &&
                pf.own?.sanctified);
        }
    });
    
    // An open altar shuts when it's due (see Schedule.js): the one on its cell, still open
    pkg.Schedule.handle('altar-close', {
        resolve:function(f) {
            const there = this.world.fixtures.get(this.key(f.x, f.y));
            return there && this.isAltar(there) ? there : null;
        },
        due:f => f.state?.open && Number.isFinite(f.openUntil) ? f.openUntil : null,
        where:f => f,
        fire:function(f) {
            this.rememberFixture(f.x, f.y);
            f.state = {...f.state, open:false};
            delete f.openUntil;
            this.world.changed();
        },
        each:function(fn) {
            for (const f of this.world.fixtures.values()) fn(f);
        }
    });
})(hc);
