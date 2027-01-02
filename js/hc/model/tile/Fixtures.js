/*  Fixtures: what sits on the ground of a cell: heals and harms, which do something
    when one of your pieces enters it, and features (barricades, brambles, later doors),
    which may be in the way. How a game makes, reveals, uses and breaks them (a module
    included in Game); their kinds, and what each can have: see FixtureKinds.js.
    
    A cell has its terrain (open ground, or a wall or a hole: see Terrain.js) and at most
    one fixture over it (GameMap.fixtures, key -> fixture), only on a cell you can stand
    on. A fixture is plain data, saved with the game: {x, y, type, subtype, pool,
    magnitude, uses, revealedAt, shown}, and hp and state if its kind has them (see
    makeFixture).
    
    Heals heal your pieces (what the piece doesn't need stays in the heal); harms damage any
    piece. Only your pieces set them off, by entering their cell: a step, being carried, a jump,
    a swap or being placed there. (Gold lies on the ground, as anything can: see Items.js,
    Collect.js.) */
(pkg => {
    'use strict';
    
    const {
            FIXTURE_HEAL, FIXTURE_HARM, FIXTURE_FEATURE, FIXTURE_TYPES, TERRAIN_STEPS_PER_METER, DAMAGE_BLUDGEONING,
            clamp, rollBetween, Parts
        } = pkg,
        {I18N:{get:i18n}} = myt,
        
        RAMP_REST = 3, // how far below a ramp's end, at most, ground past it holds it up (steps: see rampSupported)
        HISS = 0.1, // how much of what it gives off a vent lets out the turn before it blows (see FixtureKinds.js, emits)
        CONTENTS_WORN = [25, 100]; // what wears in a fixture starts at (see Durability.js)
    
    // A copy of fixture f as it is, to remember it by (see rememberFixture): not what's in
    // it, its state its own.
    const fixtureCopy = ({inventory:_inside, ...f}) => structuredClone(f);
    
    pkg.Fixtures = new JS.Module('Fixtures', {
        // A fixture's kind (with the fallback's properties, and its own type, if that isn't
        // known).
        fixtureType: function(f) {return pkg.fixtures.get(f.subtype) ?? {name:f.type, description:'', ...pkg.fixtures.fallback, type:f.type};},
        
        // The fixture at (x, y) you know of (revealed), optionally of a given type, or null.
        fixtureAt: function(x, y, type) {
            const f = this.gameMap.fixtures.get(this.key(x, y));
            return f && f.revealedAt != null && (!type || f.type === type) ? f : null;
        },
        
        /*  The fixture on cell (x, y) as your pieces last saw it (Maynard, 12-20: a door
            opened out of sight, by an enemy going through it, say, shows shut till it's
            seen again, as the terrain and the ground do: see Terrain.seenTerrainAt,
            Items.seenGroundAt): out of sight, with fog of war, as it was then if it's
            changed since (see rememberFixture; null if there was none); else the one there
            (revealed or not: see fixtureAt for one you know of), or null. Out of sight as
            the view last worked it out (see Sight.cellsInSight). For the view: the game
            goes by what's there. k: its key, if it's at hand. */
        seenFixtureOn: function(x, y, k = this.key(x, y)) {
            const {rememberedFixtures:rf} = this.world, sight = this._sight;
            return rf.size && rf.has(k) && pkg.cfg.VISION.fog && !this.over && sight && !sight.has(k) ?
                rf.get(k) : this.world.fixtures.get(k) ?? null;
        },
        
        /*  The fixture at (x, y) you know of (as fixtureAt) as your pieces last saw it (see
            seenFixtureOn), or null. */
        seenFixtureAt: function(x, y, type) {
            const f = this.seenFixtureOn(x, y);
            return f && f.revealedAt != null && (!type || f.type === type) ? f : null;
        },
        
        /*  What's on cell (x, y), a fixture or none, is about to change (its state, its
            HP, it's gone or put there: see actOnFixture, damageFixture, removeFixture, a
            harvest growing back): out of your pieces' sight but seen before, with fog of
            war, how it was is kept (a copy, without what's in it; null for none), unless it
            already is (see seenFixtureOn). Once it's in sight again, it's let go (see
            Sight.cellsInSight). */
        rememberFixture: function(x, y) {
            if (!pkg.cfg.VISION.fog || this.over) return;
            const w = this.world, k = this.key(x, y);
            if (w.rememberedFixtures.has(k) || !w.seenCells.has(k)) return;
            const sight = this.cellsInSight();
            if (!sight || sight.has(k)) return;
            const f = w.fixtures.get(k);
            w.rememberedFixtures.set(k, f ? fixtureCopy(f) : null);
        },
        
        // A harm you know of, a cloud thick enough to hurt (see Gases.isGasHarm), or a liquid
        // that hurts what's in it (see Swimming.liquidHarms). (Harms
        // only hurt what you set them off on, so the enemies, who keep off them, needn't
        // know of hidden ones.)
        isHarm: function(x, y) {
            return !!this.fixtureAt(x, y, FIXTURE_HARM) || this.isGasHarm(x, y) || this.liquidHarms(x, y);
        },
        
        /*  A new fixture of kind subtype (its type that kind's, or type if the kind isn't
            known), with its pool and magnitude rolled (by rng), not yet revealed: {x, y,
            type, subtype, pool, magnitude, uses, revealedAt, shown}, and hp and state (a
            copy of its kind's) if its kind has them, a facing (by rng) if it's orientable,
            and an inventory, holding its contents (by rng; worn, but a shop's stock), if
            it's a container, and a shop's restockAt; locked,
            with a lockDifficulty (by rng), as often as its lock says, if it has one. pool:
            what's left, or null if infinite; magnitude: what it gives, or null for all
            that's left; revealedAt: the turn it was revealed, or null; shown: whether its
            magnitude shows. */
        makeFixture: function(x, y, subtype, rng=Math.random, type=FIXTURE_FEATURE) {
            const kind = pkg.fixtures.get(subtype) ?? {...pkg.fixtures.fallback, type},
                roll = r => r ? rollBetween(r.min, r.max, rng) : null,
                f = {x, y, type:kind.type, subtype, pool:roll(kind.pool), magnitude:roll(kind.magnitude), uses:0, revealedAt:null, shown:false};
            if (kind.hp) f.hp = kind.hp;
            if (kind.holds) f.liquid = {[kind.holds.fluid]:kind.holds.capacity};
            if (Object.keys(kind.state).length) f.state = {...kind.state};
            if (kind.orientable) f.facing = Math.floor(rng() * 6);
            // (Each its own height, with heights: see height)
            if (kind.heights) {
                const [min, max] = kind.heights;
                f.height = Math.round((min + rng() * (max - min)) * 10) / 10;
            }
            // (A ramp's ends: level with the ground, till it's laid: see ramp)
            if (kind.ramp) f.low = f.high = this.terrainAt(x, y)?.top ?? 0;
            // (Locked, some: see SkillUses.js, Lockpicking)
            if (kind.lock && rng() * 100 < kind.lock.chance) {
                f.state.locked = true;
                f.lockDifficulty = roll(kind.lock.difficulty);
            }
            if (kind.inventory) {
                f.inventory = {items:[]};
                this.rollItems(f, kind.contents, rng, kind.shop ? null : CONTENTS_WORN); // (see Durability.js)
                if (kind.shop) this.stockMore(f, rng);
            }
            if (kind.shop) {
                f.restockAt = this.turn + kind.shop.restock;
                this.schedule('restock', f);
            }
            this.startDecay(f, {x, y}); // (in its hex)
            return f;
        },
        
        /*  Puts in fixture f (one that holds things), in place of what it holds, what list
            (see Items.parseItemList) gives, rolled by rng, worn as its kind's contents are
            (see makeFixture). */
        fillFixture: function(f, list, rng=Math.random) {
            f.inventory = {items:[]};
            this.rollItems(f, list, rng, this.fixtureType(f).shop ? null : CONTENTS_WORN);
        },
        
        /*  Puts in fixture f, if its kind takesLoot (a chest), what map's file has its chests
            hold besides what their kinds do (its loot: Maynard, 12-24, something from each
            cave), rolled by rng. */
        addLoot: function(f, map, rng=Math.random) {
            const loot = this.fixtureType(f).takesLoot ? map.def?.loot : null;
            if (loot?.length) this.rollItems(f, loot, rng, CONTENTS_WORN);
        },
        
        /*  Locks fixture f (one with a lock: see SkillUses.js, Lockpicking), its difficulty
            rolled by rng as its kind's lock says, or (locked false) unlocks it. */
        lockFixture: function(f, locked, rng=Math.random) {
            const {lock} = this.fixtureType(f);
            f.state = {...f.state, locked};
            if (locked && lock) {
                f.lockDifficulty = rollBetween(lock.difficulty.min, lock.difficulty.max, rng);
            } else {
                delete f.lockDifficulty;
            }
        },
        
        /*  How tall fixture f stands, meters: its own height, or its kind's (see height). */
        fixtureHeight: function(f) {return this.postHeight(f) ?? f.height ?? this.fixtureType(f).height;},
        
        /*  How much of its cell fixture f takes: its kind's size, or its own, as far along its
            kind's sizes as it is along its heights. */
        fixtureSize: function(f) {
            const {size, sizes, heights} = this.fixtureType(f);
            if (!sizes) return size;
            const [low, high] = heights, u = high > low ? (this.fixtureHeight(f) - low) / (high - low) : 1;
            return sizes[0] + (sizes[1] - sizes[0]) * Math.max(0, Math.min(1, u));
        },
        
        // ---- Features: in the way, seen through, broken ----
        
        /*  What fixture f's kind's prop (moveCost, coverage, cover, defense or stopsGas: a
            number or a formula of its state and hp) comes to for it now. */
        fixtureValue: function(f, prop) {
            const kind = this.fixtureType(f),
                v = kind[prop];
            return typeof v === 'number' ? v : pkg.attrs.evaluate(v, kind.names, {...kind.state, ...f.state, hp:f.hp ?? 0});
        },
        
        /*  Whether there's a fixture at (x, y) that's in the way: its moveCost is 0 or
            less (whether you know of it or not). */
        fixtureBlocks: function(x, y) {
            const f = this.gameMap.fixtures.get(this.key(x, y));
            return !!f && !(this.fixtureValue(f, 'moveCost') > 0);
        },
        
        /*  What stepping onto (x, y) costs, for its fixture, as a multiple of its surface's:
            its moveCost, or 1 (also for one in the way: what's in the way is the
            caller's to know, and a door opened costs what its surface does). */
        fixtureMoveCost: function(x, y) {
            const f = this.gameMap.fixtures.get(this.key(x, y)),
                v = f ? this.fixtureValue(f, 'moveCost') : 1;
            return v > 0 ? v : 1;
        },
        
        /*  Whether there's a fixture at (x, y) in the way that a step into it would do
            something to (see stepAction): one with an onStep action whose when holds (a
            shut door that isn't barred), from whatever side. Routes (Go to, Explore, the
            enemies' paths) count such a cell as one they can go on, an action dearer, for
            the step that opens it. */
        stepOpens: function(x, y) {
            const f = this.gameMap.fixtures.get(this.key(x, y));
            let retval = false;
            if (f && this.fixtureBlocks(x, y)) {
                const kind = this.fixtureType(f),
                    vars = {...kind.state, ...f.state, hp:f.hp ?? 0};
                retval = Object.values(kind.actions).some(a => a.onStep && pkg.attrs.evaluate(String(a.when), kind.names, vars));
            }
            return retval;
        },
        
        /*  How much fixture f blocks sight, 0-100: its material's opacity times its
            coverage, or 0 without a material. */
        fixtureOpacity: function(f) {
            const material = this.fixtureType(f).material;
            return material ? material.opacity * clamp(this.fixtureValue(f, 'coverage') || 0, 0, 100) / 100 : 0;
        },
        
        /*  Whether piece can break fixture f: it's a piece of yours, f has HP, and its most
            damage is more than f's DR (its kind's hardness) after its penetration, but for the
            types it's immune to (see Combat.js). Only Attack hits one (see Game.attackAt): a step into one in the way
            doesn't, so chests you only mean to open don't break (see containerStep); but
            for a creature generator, which a step into attacks, as it would an enemy (see
            Movement.boardView: target). */
        canBreakFixture: function(piece, f) {
            return piece.owner === 'player' && f?.hp != null &&
                !this.isUnusable(piece, this.equippedIn(piece, 'weapon')) && // (see Items.isUnusable)
                this.rangeThrough(piece, null, this.guardOf(this.fixtureType(f).hardness, piece, null,
                    this.thingAgainst(f, false)))[1] > 0;
        },
        
        /*  An attack on fixture f, as on a wall (see Terrain.damageWall): the attacker's
            damage roll less its DR (a critical hit's, crit true, its critical part through
            it: see Combat.hitDamage; and see hurtFixture). Returns whether that broke it (then
            it's gone: see removeFixture, leaving what its kind breaksInto on the ground there).
            A creature generator struck by a piece of yours keeps which, and when (f.hitBy,
            f.hitAt: what it spawns guards it, see Spawners.js); broken by one, that piece earns
            its destroyXp, by the skill it struck with (as a kill's: see Skills.settleXp), and
            the log says so. */
        damageFixture: function(f, attacker, attack = null, crit = false) {
            const {total:dmg, parts} = this.hitDamage(attacker, attack, crit,
                this.guardOf(this.fixtureType(f).hardness, attacker, attack, this.thingAgainst(f, false)));
            // (Not for a flask of something, which may yet do what it does: see Attacks.splash)
            if (!dmg && parts.some(p => p.immune) && !(attack?.item && this.liquidIn(attack.item))) {
                this.fx(f.x, f.y, i18n('fx-immune'), '--miss', {});
            }
            if (this.fixtureType(f).spawner && attacker?.owner === 'player') {
                f.hitBy = attacker.id;
                f.hitAt = this.turn;
            }
            return this.hurtFixture(f, dmg, attacker, attack);
        },
        
        /*  Fixture f loses dmg HP (what got through its DR; whole), to attacker's attack if
            it's one's (see damageFixture), else to a burst (see Discharges.js), knocking off
            its material's debris (see Terrain.dropDebris: on its cell), and harming what's in
            it that's softer than it (see Durability.jarInside). Returns whether that broke it.
            One that goes off (a discharge with a fuse) does, broken. */
        hurtFixture: function(f, dmg, attacker = null, attack = null) {
            let broken = false;
            // (What it hides, if it isn't what it looks like, is found: see Secrets.js)
            if (this.strikeSecret(f.x, f.y, attacker)) return false;
            if (dmg > 0) this.rememberFixture(f.x, f.y);
            if (dmg > 0) {
                // (What it had left, as spores, if it has them: see Gases.js)
                const spores = this.fixtureType(f).spores;
                if (spores) this.releaseGas(f.x, f.y, spores.gas, spores.perDamage * Math.min(dmg, f.hp));
                if (f.inventory) this.jarInside(f, Math.min(dmg, f.hp), attacker);
                f.hp -= dmg;
                this.dropDebris(this.fixtureType(f).material, f, dmg, attacker, false, attack);
                this.fx(f.x, f.y, `-${dmg}`, '--dmg', {bump:attacker ? {from:attacker} : null});
                if (f.hp <= 0) {
                    const kind = this.fixtureType(f);
                    if (kind.breaksInto?.length) {
                        this.rollGround(f.x, f.y, kind.breaksInto, this.rngFor('rolls', this.key(f.x, f.y), 'breaks', this.turn));
                    }
                    this.removeFixture(f);
                    this.fx(f.x, f.y, '', '--solid', {burst:true});
                    broken = true;
                    if (kind.spawner && attacker?.owner === 'player') {
                        this.logCombat({kind:'generator-broken', a:this.whoOf(attacker), what:kind.name});
                        this._generatorXp(f, attacker, this.attackSkill(attacker, attack));
                    }
                    if (kind.discharge && kind.discharge.fuse !== null) this.burstFixture(f, true);
                }
            }
            return broken;
        },
        
        /** @private Creature generator f's destroyXp goes to by, the piece of yours that put an
            end to it, with that skill (or none, null). Nothing for a spent one (Maynard, 12-28). */
        _generatorXp: function(f, by, skill) {
            const {spawner} = this.fixtureType(f);
            if (spawner?.destroyXp > 0 && !this.isSpent(f)) this.earnXp(by, skill, Math.round(spawner.destroyXp * pkg.XP_UNIT));
        },
        
        /*  Fixture f is gone (broken, used up, or its countdown has run out): it leaves the
            surface mix leaves (its kind's, if not given; null, none) under it, and the fixture into names (if
            there is one: its kind's destroyInto, if not given; for one that's decayed, its
            decay's) in its place, revealed if f was. What was in it falls on the ground
            there. */
        removeFixture: function(f, into = this.fixtureType(f).destroyInto, leaves = this.fixtureType(f).leaves) {
            if (this.strikeSecret(f.x, f.y)) return; // (burnt, say: see Secrets.js)
            const kind = this.fixtureType(f),
                k = this.key(f.x, f.y),
                // (Whether what's on a ramp was in sight before it went: its fall's told even
                // if it falls out of sight, see Combat.whoOf)
                seen = !!kind.ramp && this.inSight(f.x, f.y);
            this.rememberFixture(f.x, f.y);
            this.gameMap.fixtures.delete(k);
            // (A ramp: what's on it falls, and what's left of its row without rests falls
            // too: see ramp)
            if (kind.ramp) this.rampGone(f, seen);
            for (const it of f.inventory?.items ?? []) {
                this.addItem(this.groundAt(f.x, f.y, true), it, true);
            }
            if (pkg.surfaceMix(leaves)) this.putSurface(f.x, f.y, leaves);
            if (pkg.fixtures.get(into)) {
                const g = this.makeFixture(f.x, f.y, into, this.rngFor('rolls', k, 'into', this.turn));
                if (f.revealedAt != null) g.revealedAt = this.turn;
                this.gameMap.fixtures.set(k, g);
            }
        },
        
        /*  Fixture f goes to (x, y), with what's in it (it's slid, or been pushed: see Slides.js and
            Hauling.js): open ground on its map, with no other fixture. */
        moveFixture: function(f, x, y) {
            const {fixtures} = this.gameMap;
            this.rememberFixture(f.x, f.y);
            fixtures.delete(this.key(f.x, f.y));
            this.rememberFixture(x, y);
            [f.x, f.y] = [x, y];
            fixtures.set(this.key(x, y), f);
        },
        
        /*  Fixture f goes into the hole on (x, y), and it and what's in it are gone; said so, if
            it's in sight. */
        loseFixture: function(f, x, y) {
            this.rememberFixture(f.x, f.y);
            this.gameMap.fixtures.delete(this.key(f.x, f.y));
            if (!this.inSight(f.x, f.y)) return;
            const what = this.fixtureType(f).name;
            this.fx(f.x, f.y, i18n('fx-lost', what), '--miss', {});
            this.logCombat({kind:'fixture-lost', what, hole:this.surfaceOf(this.terrainAt(x, y))?.name?.toLowerCase() ?? ''});
        },
        
        /*  The words for fixture f's state now (its kind's describe: see describe; and that
            it's spent, a creature generator: see Spawners.isSpent), in order, e.g. ["shut",
            "barred"]. */
        fixtureDescription: function(f) {
            const kind = this.fixtureType(f),
                vars = {...kind.state, ...f.state, hp:f.hp ?? 0};
            return kind.describe.filter(d => pkg.attrs.evaluate(String(d.when), kind.names, vars)).map(d => d.text).concat(this.isSpent(f) ? i18n('status-generator-spent') : [], this.windWords(f), this.signWords(f));
        },
        
        /*  The light fixture f gives off now (its kind's glow: see FixtureKinds.js), {color (a CSS
            color), radius, strength, restless, steady, wave (with a cycle, its own: {turns, how
            many it takes, from (0 to 1, how far through it it was at turn 0)}, for
            pkg.glowLevel; or spent, {at, to}: from when it was to when it's ready, see
            Discharges.js; else null)}, or null for none. */
        glowOf: function(f) {
            const kind = this.fixtureType(f), {portal} = kind,
                vars = kind.glow.length ? {...kind.state, ...f.state, hp:f.hp ?? 0, ...portal ? {far:+this.hasWay(f)} : {}} : null,
                names = portal ? [...kind.names, 'far'] : kind.names,
                glow = kind.glow.find(g => g.strength > 0 && pkg.attrs.evaluate(String(g.when), names, vars));
            if (!glow) return null;
            const {cycle, ...rest} = glow, rng = cycle ? pkg.makeRng(pkg.hashString('glow|' + f.x + ',' + f.y)) : null;
            return {
                ...rest, color:glow.color === 'god' ? pkg.gods.get(f.god)?.color ?? '#ffffff' : glow.color,
                wave:f.state?.spent && Number.isFinite(f.readyAt) ? {at:f.spentAt ?? f.readyAt - 1, to:f.readyAt} : cycle ? {turns:pkg.rollBetween(...cycle, rng), from:rng()} : null
            };
        },
        
        /*  How much gas fixture f gives off at the end of turn turn, of its kind's amount (see
            emits), 0 to 1. */
        emitting: function(f, turn = this.turn) {
            const {emits} = this.fixtureType(f);
            if (!emits) return 0;
            if (!emits.every) return 1;
            const rng = pkg.makeRng(pkg.hashString('emits|' + f.x + ',' + f.y)), n = pkg.rollBetween(...emits.every, rng),
                at = (turn + Math.floor(rng() * n)) % n;
            return at < emits.lasts ? 1 : at === n - 1 ? HISS : 0;
        },
        
        // ---- Ramps and bridges (see FixtureKinds.js, ramp) ----
        
        /*  The ramp on (x, y) (see ramp: whether you know of it or not), or null. */
        rampAt: function(x, y) {
            const f = this.world.fixtures.get(this.key(x, y));
            return f && this.fixtureType(f).ramp ? f : null;
        },
        
        /*  How high ramp f's deck is at its edge toward dir (an index into hex.dirs), in
            steps: its low end's at f.low, its high end's (the opposite) at f.high, a side's
            halfway between. */
        rampEdgeTop: function(f, dir) {
            return dir === f.facing ? f.low : dir === (f.facing + 3) % 6 ? f.high : (f.low + f.high) / 2;
        },
        
        /*  How high a piece stands on ramp f, in steps: halfway along it. */
        rampTop: function(f) {return (f.low + f.high) / 2;},
        
        /*  Ramp f's row (see ramp): it and the ramps on from either end of it that run the
            same way (facing it or away from it), and meet it at the same height, end to end,
            [ramp], in order from the way f's low end is to the way its high end is. */
        rampChain: function(f) {
            const chain = [f],
                along = (from, dir, add) => {
                    let g = from;
                    for (;;) {
                        const [dx, dy] = pkg.hex.dirs[dir],
                            next = this.rampAt(g.x + dx, g.y + dy);
                        if (!next || next.facing % 3 !== f.facing % 3 || chain.includes(next) ||
                            Math.abs(this.rampEdgeTop(next, (dir + 3) % 6) - this.rampEdgeTop(g, dir)) > 1e-9) break;
                        add(next);
                        g = next;
                    }
                };
            along(f, f.facing, g => chain.unshift(g));
            along(f, (f.facing + 3) % 6, g => chain.push(g));
            return chain;
        },
        
        /*  Whether a row of ramps (chain, see rampChain) has something to rest on at both
            ends (or, a kind with overhang, at one): past each end, a wall, or open ground (not a
            hole, nor a ramp) no more than RAMP_REST steps below the deck's end there. */
        rampSupported: function(chain) {
            const first = chain[0], last = chain.at(-1),
                // (The way its first one's end is: from the next one, or its own low end's)
                way = chain.length > 1 ?
                    pkg.hex.dirs.findIndex(([dx, dy]) => chain[1].x + dx === first.x && chain[1].y + dy === first.y) :
                    first.facing,
                end = (g, dir) => {
                    const [dx, dy] = pkg.hex.dirs[dir], x = g.x + dx, y = g.y + dy, t = this.terrainAt(x, y);
                    return !!this.mapAt(x, y) && (this.isWallRecord(t) ||
                        !this.isHole(x, y) && !this.rampAt(x, y) && (t?.top ?? 0) >= this.rampEdgeTop(g, dir) - RAMP_REST);
                };
            // (Its row's ends: past its first one, and past its last one, the other way)
            const ends = [end(first, way), end(last, (way + 3) % 6)];
            return this.fixtureType(first).overhang ? ends.includes(true) : !ends.includes(false);
        },
        
        /*  Ramp f is gone (see removeFixture): a piece on it falls (see rampFell; seen,
            whether it was in sight on it); and each row of ramps that ran on from it, either
            end, left without rests (see rampSupported), is gone too. */
        rampGone: function(f, seen = false) {
            const p = this.pieceAt(f.x, f.y);
            if (p) this.rampFell(p, this.rampTop(f), seen);
            for (const dir of [f.facing, (f.facing + 3) % 6]) {
                const [dx, dy] = pkg.hex.dirs[dir], next = this.rampAt(f.x + dx, f.y + dy);
                if (!next || next.facing % 3 !== f.facing % 3) continue;
                const chain = this.rampChain(next);
                if (!this.rampSupported(chain)) {
                    for (const g of chain) if (this.world.fixtures.get(this.key(g.x, g.y)) === g) this.removeFixture(g, null);
                }
            }
        },
        
        /*  Piece p was on a ramp, its deck top steps up, that's gone: into a hole, it falls to
            its death; onto ground, it falls from the deck to it (to a liquid's surface,
            cushioned: see Terrain.fallDamage), if that's more than a step. Logged (if it
            was seen on the ramp, even falling out of sight: see Combat.whoOf). */
        rampFell: function(p, top, seen = false) {
            const where = this.surfaceOf(this.terrainAt(p.x, p.y))?.name?.toLowerCase() ?? '';
            if (this.isHole(p.x, p.y)) {
                this.logCombat({kind:'ramp-fell-in', a:this.whoOf(p, seen), hole:where});
                const hp = p.vitals.hp;
                this.damage(p, Math.ceil((hp.value - hp.min) / pkg.VITAL_UNIT) + 1, null);
                return;
            }
            const drop = (top - this.standingTop(p.x, p.y)) / TERRAIN_STEPS_PER_METER - (this.liquidOn(p.x, p.y)?.mm ?? 0) / 1000;
            if (!this.isClimb(-drop, p) || drop <= 0) return;
            const hp = this.fallDamage(drop, p.x, p.y);
            this.logCombat({kind:'ramp-fell', a:this.whoOf(p, seen), height:drop, hp});
            this.fx(p.x, p.y, i18n('fx-fell'), '--miss', {});
            if (hp > 0) this.damage(p, hp, null, null, {type:DAMAGE_BLUDGEONING});
        },
        
        // ---- Facing and actions ----
        
        /*  Which side of fixture f cell (x, y) is on: "front", "back" or "side" (see
            orientable), "any" for one that isn't orientable, or null if it isn't next to
            it. */
        fixtureSide: function(f, x, y) {
            const dir = this.neighbors(f.x, f.y).findIndex(([nx, ny]) => nx === x && ny === y);
            let side = null;
            if (dir >= 0) {
                side = this.fixtureType(f).orientable ? ['front', 'front', 'side', 'back', 'back', 'side'][(dir - f.facing + 6) % 6] : 'any';
            }
            return side;
        },
        
        /*  The names of the actions (see actions) piece p ({owner, x, y}) can do to fixture
            f now, in its kind's order: p is next to it, on a side the action can be done
            from, its when holds, and it wouldn't put f in the way of a piece on it; a piece
            of yours, only to one you know of. An enemy can do only what a step does (see
            stepAction: it opens doors). (Whether p has the points is the caller's to
            check.) */
        fixtureActions: function(p, f) {
            const kind = f ? this.fixtureType(f) : null,
                side = kind && p && (p.owner !== 'player' || f.revealedAt != null) ? this.fixtureSide(f, p.x, p.y) : null,
                vars = side ? {...kind.state, ...f.state, hp:f.hp ?? 0} : null;
            return side ? Object.entries(kind.actions).filter(([, a]) =>
                (side === 'any' || a.from.includes(side)) &&
                pkg.attrs.evaluate(String(a.when), kind.names, vars) &&
                !(this.pieceAt(f.x, f.y) && !(this.fixtureValue({...f, state:this.actedState(f, a)}, 'moveCost') > 0))
            ).map(([name]) => name) : [];
        },
        
        /*  Fixture f's state after action a (see actions): its set, worked out from its
            state as it is (a true or false one stays true or false). */
        actedState: function(f, a) {
            const kind = this.fixtureType(f),
                vars = {...kind.state, ...f.state, hp:f.hp ?? 0},
                state = {...kind.state, ...f.state};
            for (const [k, v] of Object.entries(a.set)) {
                const n = typeof v === 'boolean' ? v : pkg.attrs.evaluate(String(v), kind.names, vars);
                state[k] = typeof kind.state[k] === 'boolean' ? !!n : Number(n);
            }
            return state;
        },
        
        /*  The names of what piece p of yours can do at cell (x, y), with Use: 'rouse' (a
            piece of yours asleep there: see Needs.canRouse), 'treat:<item kind>:<wound id>'
            for each wound of a piece of yours there it can treat, with each kind of item it
            could (see SkillUses.treatActions), 'pick-pocket' (an enemy: see
            Stealth.canPickPocket), then the actions it can do to the fixture there
            (see fixtureActions), 'pick-lock' and 'harvest' (see SkillUses.canPickLock and
            canHarvest), 'take-ladder' (see Ladders.js), 'roll-bed' (see Beds.js), 'pull-lever' (see Elevators.js), 'butcher:<item id>' for each corpse there it can butcher (see
            SkillUses.butcherables), or to a switchable teleporter there you know of
            ('teleporter-off' or 'teleporter-on': see Teleporters.js), if it has the points:
            each by hand, so only in reach (see Terrain.reachOf). At its own cell, only
            bandaging itself, harvesting, butchering, taking down a ladder, rolling up a bedroll and pulling a
            lever. */
        useActions: function(p, x, y) {
            if (!this.canAfford(p)) return [];
            const f = this.fixtureAt(x, y),
                butcher = this.butcherables(p, x, y).map(it => pkg.SkillUses.BUTCHER + it.id);
            // (See Ladders.js, Beds.js, Elevators.js)
            const ladder = [...this.ladderToTake(p, x, y) ? ['take-ladder'] : [], ...this.bedToRoll(p, x, y) ? ['roll-bed'] : [], ...this.leverAt(p, x, y) ? ['pull-lever'] : []];
            if (x === p.x && y === p.y) return [...this.treatActions(p, p), ...this.canHarvest(p, f) ? ['harvest'] : [], ...ladder, ...butcher];
            const q = this.pieceAt(x, y),
                t = this.teleporterAt(x, y),
                known = !this.cellsInSight() || this.gameMap.seenCells.has(this.key(x, y)),
                // (By hand: only in reach, see Terrain.reachOf)
                reach = this.inReach(p, x, y);
            return [
                ...q && this.canRouse(p, q) ? ['rouse'] : [],
                ...q ? this.treatActions(p, q) : [],
                ...q && this.canPickPocket(p, q) ? ['pick-pocket'] : [],
                ...reach ? this.fixtureActions(p, f) : [],
                ...this.canPickLock(p, f) ? ['pick-lock'] : [],
                ...this.canHarvest(p, f) ? ['harvest'] : [],
                ...ladder,
                ...butcher,
                ...t?.switchable && known && this.adjacent(p, t) && reach ?
                    [t.on ? 'teleporter-off' : 'teleporter-on'] : []
            ];
        },
        
        /*  The cells next to piece p, and its own, with something it can do with Use (see
            useActions). */
        useTargets: function(p) {
            return this.canAct(p) ?
                [...this.neighbors(p.x, p.y), [p.x, p.y]].map(([x, y]) => ({x, y}))
                    .filter(c => this.useActions(p, c.x, c.y).length) : [];
        },
        canUse: function(p) {return this.useTargets(p).length > 0;},
        
        /*  Piece p does action name at (x, y), if it can (see useActions): rouses or
            treats the piece there, or does it to the fixture there, for an action. Returns
            whether it did. */
        playerUse: function(p, x, y, name) {
            if (name === 'rouse') return this.playerRouse(p, this.pieceAt(x, y));
            if (name === 'pick-pocket') return this.playerPickPocket(p, this.pieceAt(x, y));
            const treat = this.treatOf(name);
            if (treat) return this.playerTreat(p, this.pieceAt(x, y), treat.kind, treat.woundId);
            if (name === 'pick-lock') return this.playerPickLock(p, this.fixtureAt(x, y));
            if (name === 'harvest') return this.playerHarvest(p, this.fixtureAt(x, y));
            if (name === 'take-ladder') return this.playerTakeLadder(p, x, y);
            if (name === 'roll-bed') return this.playerRollBed(p, x, y);
            if (name === 'pull-lever') return this.playerPullLever(p, x, y);
            if (name.startsWith(pkg.SkillUses.BUTCHER)) {
                return this.playerButcher(p, x, y, Number(name.slice(pkg.SkillUses.BUTCHER.length)));
            }
            if (name === 'teleporter-on' || name === 'teleporter-off') {
                // (A switchable teleporter: on, or off)
                return this.doAction(p, this.canAct(p) && this.useActions(p, x, y).includes(name), null, () => {
                    this.teleporterAt(x, y).on = name === 'teleporter-on';
                    this.fx(x, y, i18n('fx-' + name), '--place-ink', {});
                });
            }
            const f = this.fixtureAt(x, y),
                ok = this.canAct(p) && this.inReach(p, x, y) && this.fixtureActions(p, f).includes(name);
            return this.doAction(p, ok, null, () => {
                this.actOnFixture(f, name);
            });
        },
        
        /*  Enemy piece p steps into (x, y), if a step there does something to the fixture
            there (see stepAction: opens a door), for an action. Returns whether it did. */
        enemyStepAction: function(p, x, y) {
            const step = this.canAfford(p) ? this.stepAction(p, x, y) : null,
                done = !!step;
            if (done) {
                this.actOnFixture(this.gameMap.fixtures.get(this.key(x, y)), step.action);
                this.spend(p);
            }
            return done;
        },
        
        /*  Fixture f has action name done to it (see actions): its state is what the action
            sets. */
        actOnFixture: function(f, name) {
            this.rememberFixture(f.x, f.y);
            f.state = this.actedState(f, this.fixtureType(f).actions[name]);
            this.world.changed(); // it may block sight differently now (see World.version)
        },
        
        /*  What piece p stepping into (x, y) does to the fixture there, if it's one that's
            in the way (one you know of, for a piece of yours), with an onStep action:
            {action}, the name of the first of those it can do now (see fixtureActions), or
            null if it can't do any (it doesn't step, or attack, either: a barred door, say);
            undefined if there's no such fixture there. */
        stepAction: function(p, x, y) {
            const f = p.owner === 'player' ? this.fixtureAt(x, y) : this.gameMap.fixtures.get(this.key(x, y)),
                onStep = f && this.fixtureBlocks(x, y) ? Object.entries(this.fixtureType(f).actions).filter(([, a]) => a.onStep).map(([name]) => name) : [];
            let retval;
            if (onStep.length) {
                const name = this.fixtureActions(p, f).find(n => onStep.includes(n));
                retval = name ? {action:name} : null;
            }
            return retval;
        },
        
        /*  Piece p of yours steps into (x, y), next to it, where there's a container you
            know of in the way (a chest, a cabinet): if what's in it can't be got at, it does
            the first action that lets it be, if it can (opens a shut chest), for an action.
            Returns whether what's in it can be got at now (the caller opens the inventory: see
            App.stepInto), or undefined if there's no such container there (it's a step as
            usual). */
        containerStep: function(p, x, y) {
            const f = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ?
                this.fixtureAt(x, y) : null;
            let retval;
            if (f?.inventory && this.fixtureBlocks(x, y)) {
                retval = this.fixtureOpen(f);
                if (!retval) {
                    const actions = this.fixtureType(f).actions,
                        name = this.fixtureActions(p, f).find(n =>
                            this.fixtureValue({...f, state:this.actedState(f, actions[n])}, 'access'));
                    retval = !!name && this.playerUse(p, x, y, name);
                    if (!name) this.noteLocked(f);
                }
            }
            return retval;
        },
        
        /*  Whether a step of piece p's of yours into (x, y), next to it, only looks at what's
            in the way there, in the Inventory (Maynard, 12-22: a font, clicked, or an altar:
            what can be done with them is there, Drink, Fill from…, Pray…; not one that's
            open, which it's a step into: see Prayer.portalAt; and see App.stepInto). */
        lookStep: function(p, x, y) {
            const f = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ? this.fixtureAt(x, y) : null;
            return !!f && this.fixtureBlocks(x, y) && (!!this.fixtureType(f).holds || this.isAltar(f)) && !this.portalAt(x, y);
        },
        
        /*  If fixture f is locked, says so over it (a step into it did nothing). */
        noteLocked: function(f) {
            if (f?.state?.locked) this.fx(f.x, f.y, i18n('fx-locked'), '--miss', {});
        },
        
        /*  Reveals the fixtures your pieces now find (revealMode), and shows the magnitudes
            they now see (showMagnitude). After your pieces move. */
        revealFixtures: function() {
            const sight = this.cellsInSight(),
                players = this.piecesOf('player'),
                finds = (f, {mode, range}) => mode === 'instant'
                    ? !sight || sight.has(this.key(f.x, f.y))
                    : mode === 'proximity' && players.some(p => this.cellDist(p, f) <= range);
            for (const f of this.gameMap.fixtures.values()) {
                // (Nothing left to find of most of them)
                if (f.revealedAt != null && f.shown) continue;
                const kind = this.fixtureType(f);
                // One in the way shows once it's in sight, whatever its kind says.
                if (f.revealedAt == null && finds(f, this.fixtureBlocks(f.x, f.y) ? {mode:'instant', range:0} : kind.reveal)) {
                    f.revealedAt = this.turn;
                    // (A creature generator, as an enemy coming into sight is: see Spawners.js;
                    // not a free one: Maynard, 12-28, it gave the black stalagmites away)
                    if (kind.spawner && !kind.spawner.free) this.logCombat({kind:'generator-seen', what:kind.name});
                }
                if (f.revealedAt != null && !f.shown && finds(f, kind.showMagnitude)) {
                    f.shown = true;
                }
            }
        },
        
        /*  Your pieces that just moved set off the fixtures they're on: harms first, then
            heals. */
        landOnFixtures: function(pieces) {
            // (A liquid that hurts, or over its head: see Swimming.immerse, swimStep)
            for (const p of pieces) {
                if (this.pieces.has(p.id) && this.liquidHarms(p.x, p.y)) this.immerse(p);
                if (this.pieces.has(p.id) && this.mustSwim(p.x, p.y, this.heightOf(p))) this.swimStep(p);
            }
            for (const type of [FIXTURE_HARM, FIXTURE_HEAL]) {
                for (const g of pieces) {
                    // (A trap hidden in the floor goes off all the same: see Secrets.js)
                    const s = g.owner === 'player' ? this.secretAt(g.x, g.y) : null;
                    if (s?.fixture?.type === type) this.findSecret(s);
                    const f = g.owner === 'player' && this.pieces.has(g.id) ? this.gameMap.fixtures.get(this.key(g.x, g.y)) : null;
                    if (f?.type === type && !this.over) this.useFixture(f);
                }
            }
        },
        
        /*  One of your pieces has entered fixture t: it's revealed (with its magnitude),
            and gives each piece in its area, nearest first, its magnitude (less with fade),
            as long as its pool lasts (a heal gives only what's needed and keeps the rest).
            Then it's gone if its pool is empty or it's used up; a heal nobody needed isn't
            used at all. An enemy a harm kills is no one's kill (see Game.hurt). */
        useFixture: function(t) {
            const type = this.fixtureType(t),
                {radius, shape} = type.area,
                inArea = p => shape === 'ring' ? this.cellDist(p, t) === radius : this.cellDist(p, t) <= radius,
                affects = p => (t.type === FIXTURE_HARM || p.owner === 'player') && inArea(p),
                hit = this.mapPieces().filter(affects)
                    .sort((a, b) => this.cellDist(a, t) - this.cellDist(b, t) || a.id - b.id),
                {mode, n} = type.duration;
            t.revealedAt ??= this.turn;
            t.shown = true;
            let used = 0;
            for (const p of hit) {
                if (this.pieces.has(p.id) && t.pool !== 0 && !this.over) {
                    const full = t.magnitude ?? t.pool,
                        share = shape === 'fade' ? (radius + 1 - this.cellDist(p, t)) / (radius + 1) : 1,
                        amount = Math.min(Math.round(full * share), t.pool ?? Infinity);
                    if (amount > 0) {
                        const n = this.fixtureEffect(t, p, amount);
                        if (t.pool != null) t.pool -= n;
                        used += n;
                    }
                }
            }
            if (used > 0 || t.type !== FIXTURE_HEAL) t.uses++;
            if (t.pool === 0 || (mode === 'once' && t.uses > 0) || (mode === 'count' && t.uses >= n)) {
                this.removeFixture(t);
                if (t.type === FIXTURE_HARM) this.fx(t.x, t.y, '', '--harm', {vanish:true});
            }
        },
        
        /*  What harm fixture t does amount of, as a harm (see Harms.js): split between its
            damage types by their shares (see FixtureKinds.js, damage), whole points. */
        fixtureHurts: function(t, amount) {
            const shares = Object.entries(this.fixtureType(t).damage ?? {[DAMAGE_BLUDGEONING]:1}),
                all = shares.reduce((n, [, w]) => n + w, 0),
                hurts = {};
            let left = amount;
            shares.forEach(([type, w], i) => {
                const n = i === shares.length - 1 ? left : Math.round(amount * w / all);
                hurts[type] = n;
                left -= n;
            });
            return hurts;
        },
        
        /*  How much harm fixture t would do to a piece on it, entering it: its magnitude
            (or what's left of its pool), as much as its pool has (see useFixture). */
        fixtureAmount: function(t) {return Math.min(t.magnitude ?? t.pool ?? 0, t.pool ?? Infinity);},
        
        // What fixture t (a heal or a harm) does to piece p, amount times: a harm's split
        // between its damage types by their shares (see FixtureKinds.js, damage), less the
        // piece's resistance and armor. Returns how much of it was used (all of it but for a
        // heal: what it healed).
        fixtureEffect: function(t, p, amount) {
            let used = amount;
            if (t.type === FIXTURE_HEAL) {
                // (As many of its points as it's short of, a part of one used up)
                used = Math.min(amount, Math.ceil(this.maxHpOf(p) - this.hpOf(p)));
                const n = used > 0 ? this.heal(p, used) : 0;
                if (n) this.fx(p.x, p.y, `+${n} HP`, '--heal', {delay:60});
            } else {
                // (A harm, see Harms.js, that armor stops too)
                const harm = this.harmParts(p, this.fixtureHurts(t, amount), {armor:true});
                this.logCombat({kind:'harm', d:this.whoOf(p), dmg:harm.total});
                if (!(harm.total > 0)) this.fx(p.x, p.y, '0', '--miss', {});
                this.dealHarm(p, harm);
                this.knockBack(p, t, harm.parts); // (a blast: see Knockback.js)
            }
            return used;
        },
        
        /*  The fixtures of map m (the current one) that need looking at every turn (see
            tickFixtures, Spawners.tickSpawners): {ticking (what holds a liquid that fills
            back up, and what goes after a countdown: see holds, duration), emitters (what
            gives off gas: see emits), burnable (what can burn: see Fires.js), spawners (the
            creature generators), discharges (what strikes at what comes near: see
            Discharges.js), boards (who's for hire: see Recruits.js), keepers (what somebody's
            always by: see Keepers.js), loose (what slides: see Slides.js), works (the springs and drains: see
            Flow.waterworksStep), glowing (what may give off light: see Light.js)}, found again only when
            its fixtures have changed (see World.fixturesVersion: Maynard, 12-13, so a turn
            needn't look at every one, the town's trees and all). */
        fixturesToTick: function(m = this.gameMap) {
            const v = this.world.fixturesVersion;
            if (m._toTick?.v !== v) {
                const ticking = [], emitters = [], burnable = [], spawners = [], discharges = [], boards = [], keepers = [], works = [], altars = [], frail = [], bound = [], hiding = [], loose = [], glowing = [];
                for (const f of m.own(m.fixtures)) {
                    const kind = this.fixtureType(f);
                    if (kind.holds?.refill > 0 || kind.duration?.mode === 'countdown') ticking.push(f);
                    if (kind.emits) emitters.push(f);
                    if (kind.material?.burns) burnable.push(f);
                    if (kind.spawner) spawners.push(f);
                    if (kind.portal?.fire > 0) altars.push(f);
                    if (kind.discharge) discharges.push(f);
                    if (kind.forHire) boards.push(f);
                    if (kind.keeper) keepers.push(f);
                    if (kind.spring || kind.drain) works.push(f);
                    if (kind.loose) loose.push(f);
                    if (kind.glow.length) glowing.push(f);
                    if (f.follows || f.hums) bound.push(f); // (see Bound.js)
                    if (kind.reveal.mode === 'hidden') hiding.push(f); // (see Secrets.js)
                    if (kind.immunities && f.hp != null) frail.push(f); // (see Gases.gasFixtures)
                }
                m._toTick = {v, ticking, altars, emitters, burnable, spawners, discharges, boards, keepers, works, frail, bound, hiding, loose, glowing};
            }
            return m._toTick;
        },
        
        /*  At the end of a turn: the current map's fixtures whose countdown (from when they
            were revealed) has run out are gone, and what holds a liquid fills back up. (What
            was harvested grows back, and a shop restocks, when it's due: see the schedule,
            below.) */
        tickFixtures: function() {
            for (const t of [...this.fixturesToTick().ticking]) {
                if (this.gameMap.fixtures.get(this.key(t.x, t.y)) !== t) continue;
                // (What holds a liquid fills back up: see holds)
                const holds = this.fixtureType(t).holds;
                if (holds?.refill > 0) {
                    const room = holds.capacity - this.heldMl(t);
                    if (room > 0) {
                        // (Out of sight, it looks as full as it did: Maynard, 12-23, a font seen
                        // filling by a piece asleep)
                        this.rememberFixture(t.x, t.y);
                        t.liquid ??= {};
                        t.liquid[holds.fluid] = (t.liquid[holds.fluid] ?? 0) + Math.min(room, holds.refill);
                    }
                }
                if (t.revealedAt != null) {
                    const {mode, n} = this.fixtureType(t).duration;
                    if (mode === 'countdown' && this.turn - t.revealedAt >= n) {
                        this.removeFixture(t);
                        this.fx(t.x, t.y, '', '--' + t.type, {vanish:true});
                    }
                }
            }
        },
        
        /*  Shop f's stock is rolled again (see shop), what was there gone, and it's next
            rolled restock turns from now (on the schedule: see below). */
        restock: function(f) {
            const kind = this.fixtureType(f);
            f.inventory = {items:[]};
            this.rollItems(f, kind.contents, Math.random);
            if (kind.shop) this.stockMore(f, Math.random);
            f.restockAt = this.turn + (kind.shop?.restock ?? Infinity);
            this.schedule('restock', f);
        },
        
        /*  Shop f gets, rolled by rng, what it stocks by how the quests stand (its kind's
            shop's later: see shop), and what it keeps for a few (its specials: see
            Trade.stockFor). */
        stockMore: function(f, rng) {
            const {later, specials} = this.fixtureType(f).shop, got = {inventory:{items:[]}};
            for (const {when, items} of later) {
                try {
                    if (pkg.quests.condition(when)(this.questScope())) this.rollItems(f, items, rng);
                } catch (err) {
                    // (Nothing to ask of: the tests, mostly, have no quests)
                    if (pkg.quests.ids().length) console.warn('Shop', f.subtype, 'stocks when', when + ':', err.message);
                }
            }
            this.rollItems(got, specials, rng);
            for (const it of got.inventory.items) {
                it.special = true;
                f.inventory.items.push(it);
            }
        },
        
        /*  How much liquid fixture f holds (see holds), in mL (0 for one that holds none). */
        heldMl: function(f) {return Parts.total(f.liquid);},
        
        /*  Takes up to ml mL of the liquid fixture f holds (see holds), each fluid in its
            share. Returns what was taken, {fluid:mL}. */
        takeHeld: function(f, ml) {
            const all = this.heldMl(f);
            return Parts.split(f.liquid ?? {}, all > 0 ? Math.min(1, ml / all) : 0);
        },
        
        /*  What of parts ({fluid:mL}), poured out or wrung out onto cell (x, y), or splashed
            there, by piece by, lies there (see Flasks.playerPour, Absorbents.playerWring,
            Attacks.splashLiquid): all of it but what a fixture there takes in (see offerings),
            into its offered ({fluid:mL}), told with a word; an altar sanctified by it, once
            what it's had is enough (see portal), said so too, or what it cleanses, cleansed
            (see cleanse). parts isn't changed. */
        offerAt: function(x, y, parts, by = null) {
            const f = this.gameMap.fixtures.get(this.key(x, y)),
                takes = f ? this.fixtureType(f).offerings : null,
                rest = {...parts},
                taken = {};
            for (const fluid of takes ?? []) {
                if (rest[fluid] > 0) {
                    taken[fluid] = rest[fluid];
                    delete rest[fluid];
                }
            }
            const ml = Parts.total(taken);
            if (ml > 0) {
                f.offered ??= {};
                for (const [fluid, n] of Object.entries(taken)) f.offered[fluid] = (f.offered[fluid] ?? 0) + n;
                this.fx(x, y, i18n('fx-offered', this.fixtureType(f).name,
                    this.itemLabel({kind:pkg.liquids.LIQUID, parts:taken, count:ml})), '--place-ink', {});
                // (Enough, an altar's sanctified: Maynard, 12-20, see Prayer.js)
                const {portal, cleansed} = this.fixtureType(f),
                    enough = needs => Object.entries(needs).every(([fluid, need]) => (f.offered[fluid] ?? 0) >= need);
                if (cleansed && enough(cleansed.by)) this.cleanse(f, by);
                // (One that wants a fire as well, and has none, says so: Maynard, 1-1)
                if (portal && !this.sanctifyAltar(f) && this.altarWants(f) === 'fire') {
                    this.fx(x, y, i18n('fx-wants-fire'), '--miss', {delay:400});
                    this.logCombat({kind:'wants-fire', a:null, altar:this.fixtureName(f)});
                }
            }
            return rest;
        },
        
        /*  What altar f still wants before it's sanctified (see FixtureKinds.js, portal):
            'offering' (more of what's poured on it), 'fire' (it's had that, and there's none on
            its cell hot enough, nor anything lit lying there), or null: nothing, or it is. */
        altarWants: function(f) {
            const {portal} = this.fixtureType(f);
            if (!portal || f.state?.sanctified) return null;
            if (!Object.entries(portal.sanctify).every(([fluid, need]) => (f.offered?.[fluid] ?? 0) >= need)) return 'offering';
            return portal.fire > 0 && this.fireOn(f.x, f.y) < portal.fire &&
                !this.gameMap.ground.get(this.key(f.x, f.y))?.inventory.items.some(it => this.isLit(it)) ? 'fire' : null;
        },
        
        /*  Altar f is sanctified, if it has all it wants (see altarWants) and isn't: told, and
            logged. Returns whether it is now. */
        sanctifyAltar: function(f) {
            if (f.state?.sanctified) return true;
            if (!this.fixtureType(f).portal || this.altarWants(f)) return false;
            this.rememberFixture(f.x, f.y);
            f.state = {...f.state, sanctified:true};
            this.world.changed(); // (it glows its god's color now)
            this.fx(f.x, f.y, i18n('fx-sanctified', this.fixtureName(f)), '--place-ink', {delay:400});
            this.logCombat({kind:'sanctified', a:null, altar:this.fixtureName(f)});
            return true;
        },
        
        /*  At the end of a turn: the current map's altars that want a fire (see altarWants), and
            have one now, are sanctified. */
        tendAltars: function() {
            for (const f of this.fixturesToTick().altars) this.sanctifyAltar(f);
        },
        
        /*  Fixture f, with enough on it of what cleanses it (see cleansed), is gone, and what it
            becomes is in its place: a liquid as deep in the ground as a pool is (its level that
            of the lowest ground beside it, a hole apart, so it stays). A creature generator's
            destroyXp is by's, if that's a piece of yours. */
        cleanse: function(f, by = null) {
            const kind = this.fixtureType(f), {x, y} = f, mix = pkg.surfaceMix(kind.cleansed.into) ?? {},
                deep = Math.round(Object.entries(mix).reduce((ml, [part, n]) => ml + (pkg.items.get(part)?.loose ? 0 : n), 0) /
                    (pkg.TERRAIN_CELL_AREA * 1000000) * TERRAIN_STEPS_PER_METER);
            this.removeFixture(f, null, null);
            if (deep > 0) {
                const top = this.terrainAt(x, y)?.top ?? 0,
                    beside = this.neighbors(x, y).filter(([nx, ny]) => !this.isWall(nx, ny)).map(([nx, ny]) => this.terrainAt(nx, ny)?.top ?? 0),
                    level = Math.min(top, ...beside.filter(n => n >= top - deep));
                this.gameMap.terrain.set(this.key(x, y), this.makeTerrain(x, y, {
                    ...this.terrainAt(x, y), top:Math.max(this.gameMap.frame().bottom + 1, level - deep)
                }));
            }
            this.addToMix(x, y, mix);
            this.world.changed();
            this.fx(x, y, '', '--heal', {burst:true});
            this.logCombat({kind:'cleansed', a:by ? this.whoOf(by) : null, what:kind.name});
            if (by?.owner === 'player') this._generatorXp(f, by, null);
        },
        
        /*  Turns left before a countdown fixture is gone, or null. */
        turnsLeft: function(t) {
            const {mode, n} = this.fixtureType(t).duration;
            return mode === 'countdown' && t.revealedAt != null ? Math.max(0, n - (this.turn - t.revealedAt)) : null;
        }
    });
    
    // Fixtures decay (see Decayable.js): as if broken, what they decay into (if anything) in
    // their place; what's in one is gone with it, unless its decay keeps it.
    // What's harvested grows back, and a shop restocks, when it's due (see Schedule.js: its
    // regrowAt, its restockAt), in any map in play: the fixture on its cell (a copy of the
    // one scheduled, it may be: one put there by hand, say)
    const onCell = function(f) {return this.world.fixtures.get(this.key(f.x, f.y)) ?? null;},
        placed = f => f,
        allFixtures = function(fn) {
            for (const f of this.world.fixtures.values()) fn(f);
        };
    pkg.Schedule.handle('regrow', {
        resolve:onCell,
        due:f => f.regrowAt ?? null,
        where:placed,
        fire:function(f) {
            this.rememberFixture(f.x, f.y);
            f.state = {...f.state, grown:true};
            delete f.regrowAt;
        },
        each:allFixtures
    });
    pkg.Schedule.handle('restock', {
        resolve:onCell,
        due:f => Number.isFinite(f.restockAt) ? f.restockAt : null,
        where:placed,
        fire:function(f) {this.restock(f);},
        each:allFixtures
    });
    
    pkg.Decayable.handle({
        is:thing => thing.subtype !== undefined && FIXTURE_TYPES.includes(thing.type),
        decayOf:function(f) {return this.fixtureType(f).decay;},
        each:function(fn) {
            for (const f of this.world.fixtures.values()) fn(f);
        },
        where:function(f) {return this.world.fixtures.get(this.key(f.x, f.y)) === f ? f : null;},
        decay:function(f, decay) {
            if (!decay.contentsPreserved) delete f.inventory;
            this.removeFixture(f, decay.into);
        }
    });
})(hc);
