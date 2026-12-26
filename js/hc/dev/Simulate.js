/*  A combat simulator, for balancing: fights between a hero and enemy groups, played out
    by the real game (its rules, profiles, action points and squad AI), with nothing drawn.
    Only loaded for development: index.html?dev, or tools/sim.mjs from the command line.
    
    hc.simulate(opts, callback) calls back with one row per enemy tier or group:
        {name, fights, wins, losses, timeouts, winRate (%), turns (on average), hpLeft
        (your HP at the end of the fights you won, on average, and in % of max), dealt and
        taken (damage, on average), hits and misses (yours and theirs, in %), shots and
        theirShots (attacks past the cells next to the attacker, reaches, throws and
        shots, a fight on average), theirFirst (the turn of the enemies' first attack, on
        average: a fight's last, if they never attacked), groups ({id:count}: what each
        tier picked), hero (what the hero is and has equipped)}.
    opts (all optional):
        map        the map whose rules, enemy AI and challengeTable to use ("caverns_1")
        level      your hero's level (1)
        species    your hero's species ("human")
        background its background, picked beside the character block's own (an
                   adventurer's), giving its gear (the first playable one that fits, if not
                   given: an urchin, with a dagger); e.g. "hunter" (a short bow and
                   arrows), "soldier" (a spear), "thief" (a dagger and darts), "farmhand" (a
                   sling and stones)
        stats      stats to change from its baseline (its species' typical ones with its
                   backgrounds' adjustments), {stat:value}
        train, favor  the skill its character trains and the one it favors, beside its
                   backgrounds' (see Skills.js): its weapon's (Unarmed with none), if not
                   given. Its skills are built from its level as an enemy's are (the XP to
                   get there, shared by its trained skills, a favored one twice: see
                   Skills.levelSkills)
        items      what it carries in place of what its backgrounds give it, item kind ids
                   ("dart:8" for 8, "long_sword+fine" for a fine one: see Quality.js), what can be equipped equipped in order (e.g.
                   ["long_sword", "leather_armor", "iron_helm"]): gear for its level
        tiers      challenges to pick a group for each fight from, in the map's
                   challengeTable (e.g. [0, 3, 5]); or
        groups     enemy or group ids to fight (e.g. ["goblin", "goblin_pair"]); if
                   neither is given, every tier's lowest challenge
        fights     fights for each (200)
        distance   how far off the enemies start (4: in sight, so both sides get initiative)
        maxTurns   a fight not over by then is a timeout (100)
        seed       for the fights' rolls and picks (1); the AI also uses Math.random, so
                   runs differ a little
        rules      rules to change, {id:value}, over the map's (e.g. {hitChance:'...'})
        ai         the enemy AI's attrs to change, {id:value}, over the map's (e.g.
                   {flankSetup:0}: see SquadAI.js)
        raise      how many levels higher than their kind's the enemies are (the map's
                   enemyLevels: see CavernsSpawnGenerator.js)
        swarm      how many more of your pieces there are, linked to the hero (0): a fight
                   is lost when the hero (your core) is
        followers  the backgrounds (["soldier", "hunter"]) of followers it has, linked to it,
                   at its level, on auto-pilot (Maynard, 12-25: see AutoFight.js), fighting
        terrain    'open' (the default: plain ground) or 'mixed': surfaces scattered
                   round the arena, a sixth each of loose stone, mud and stream (for
                   footing: see Solids.js)
        hold       the hero holds its ground (Maynard, 12-13: for how readily the enemies
                   come on): it attacks what it can, but never steps
    
    The hero is played by a simple bot: each of your pieces in turn attacks the enemy next
    to it with the least HP (a step into it), else makes its best
    attack past the cells next to it (a reach, a shot, or a throw of what it carries but
    hasn't equipped, by expected damage: Attack and Throw), else steps toward the nearest
    enemy (unless it holds), while it has the points, then the turn ends. It never throws its weapon, picks
    nothing up and doesn't keep its distance. A better player would do better, so these numbers are on the hard
    side. The arena: no walls, no spawning, and no levelling in the fight beyond what kills
    give. Each row also has aiMs: the enemies' turns' time, on average a turn (ms). */
(pkg => {
    'use strict';
    
    const {hexDist, attrs:{pickTier}} = pkg,
        
        DEFAULTS = {
            map:'caverns_1', level:1, fights:200, distance:4, maxTurns:100, seed:1,
            rules:{}, ai:{}, raise:null, swarm:0, followers:[], terrain:'open', species:'human', background:null, stats:{}, items:null,
            train:null, favor:null, hold:false
        },
        
        // Mixed terrain's surfaces, each with its share of the arena's cells (the rest plain)
        MIXED = [['loose_stone', 1 / 6], ['mud', 1 / 6], ['stream', 1 / 6]],
        
        // The groups to fight, [{name, pick(rng)}], from opts and the map's challengeTable.
        opponents = (opts, table) => {
            if (opts.groups) return opts.groups.map(id => ({name:id, pick:() => id}));
            const tiers = opts.tiers ?? table.map(t => t.min);
            return tiers.map(n => ({name:'tier ' + n, pick:rng => pickTier(table, n, rng)}));
        },
        
        /*  One fight: a new game with only your hero, at level, and group id spawned
            distance off. Returns {outcome:'won'|'lost'|'timeout', turns, hp, maxHp, tally}. */
        fight = (gameMap, id, opts, seed) => {
            const game = new pkg.Game();
            game.mapDef = gameMap;
            game.seed = seed;
            game.reset();
            game.rules = game.gameMap.rules = {...game.rules, ...pkg.settings.cleanRules(opts.rules, 'Simulation')};
            // An empty arena: no terrain, nothing spawning, nothing new revealed.
            game.gameMap.terrain.clear();
            game.gameMap.fixtures.clear();
            for (const e of game.piecesOf('enemy')) game.removePiece(e);
            const rng = pkg.makeRng(seed);
            if (opts.terrain === 'mixed') {
                for (const {x, y} of pkg.hex.disk(0, 0, 10)) {
                    let r = rng();
                    for (const [surface, share] of MIXED) {
                        if (r >= 0 && r < share && hexDist({x, y}, {x:0, y:0}) > 0) {
                            game.gameMap.terrain.set(game.key(x, y), game.makeGround(x, y, surface));
                        }
                        r -= share;
                    }
                }
            }
            const tiles = game.gameMap.tileGenerator, spawns = game.gameMap.spawnGenerator;
            spawns.attrs = {...spawns.attrs, enemyLevels:opts.raise};
            tiles.piecesMoved = spawns.piecesMoved = spawns.turnEnded = () => {};
            game.revealFixtures = () => {};
            // The combat log, tallied rather than kept
            const tally = {dealt:0, taken:0, hits:0, misses:0, theirHits:0, theirMisses:0, shots:0, theirShots:0, first:null};
            game.logCombat = e => {
                const yours = e.a?.owner === 'player';
                if (!yours && e.a && ['hit', 'soak', 'miss'].includes(e.kind)) tally.first ??= game.turn;
                if (e.kind === 'hit' || e.kind === 'soak') {
                    tally[yours ? 'hits' : 'theirHits']++;
                    tally[yours ? 'dealt' : 'taken'] += e.dmg ?? 0;
                } else if (e.kind === 'miss') {
                    tally[yours ? 'misses' : 'theirMisses']++;
                }
            };
            
            const hero = game.getPlayerCore();
            makeHero(game, hero, opts);
            hero.level = opts.level;
            game.levelSkills(hero);
            const heroIs = heroText(game, hero); // (as it starts: once it's dead, its gear is on its corpse)
            game.updateMaxHp(hero);
            game.setHp(hero, Infinity);
            hero.ap = game.actionCost(hero);
            // The swarm: pieces linked to the hero, round it
            game.setGold(1e6);
            for (let i = 0, cells = pkg.hex.dirs.slice(2); i < opts.swarm && i < cells.length; i++) {
                game.playerPlace(cells[i][0], cells[i][1], hero);
            }
            game.setGold(0);
            // Its followers, round it, each fighting by itself
            for (const [i, background] of opts.followers.entries()) {
                const [dx, dy] = pkg.hex.dirs[(i + 2) % 6],
                    p = game.addFollower(hero, dx, dy, {species:opts.species, backgrounds:[background]});
                game.setOrder(p, 'fight');
            }
            for (const p of game.piecesOf('player')) p.ap = game.actionCost(p);
            // The enemies' turns, timed, and their attacks past the cells next to them counted
            let aiMs = 0, aiTurns = 0;
            const enemyAttack = game.enemyAttack;
            game.enemyAttack = function(...args) {
                const done = enemyAttack.apply(this, args);
                if (done) tally.theirShots++;
                return done;
            };
            const enemyPhase = game.enemyPhase;
            game.enemyPhase = function() {
                const t0 = performance.now();
                enemyPhase.call(this);
                aiMs += performance.now() - t0;
                aiTurns++;
            };
            if (!spawns.spawnGroup(id, [[opts.distance, 0]])) {
                throw new Error('Simulation: cannot spawn ' + id);
            }
            game.recomputeRanks();
            game.gameMap.initiativeTurn = null;   // (the start's enemies, removed, may have had it)
            game.noticeEnemies();
            
            while (!game.over && game.piecesOf('enemy').length && game.turn <= opts.maxTurns) {
                const turn = game.turn;
                for (const p of game.piecesOf('player').filter(q => game.orderOf(q) !== 'fight')) {
                    const going = () => !game.over && game.turn === turn && game.pieces.has(p.id) && game.canMove(p) &&
                        game.piecesOf('enemy').length;
                    while (going() && heroAct(game, p, tally, opts.hold)) {/* (acts while it can) */}
                }
                if (!game.over && game.turn === turn) game.playerWait();
            }
            return {
                outcome:game.over ? 'lost' : game.piecesOf('enemy').length ? 'timeout' : 'won',
                // (Of its whole max HP, not what its critical wounds leave it: Maynard, 12-25)
                turns:game.turn, hp:game.hpShown(hero), maxHp:game.baseMaxHpOf(hero), tally, aiMs, aiTurns,
                hero:heroIs, followers:game.piecesOf('player').filter(p => p !== hero).length
            };
        },
        
        /*  Makes the hero opts.species with opts.background (beside the character block's
            own picks), its stats its baseline with opts.stats over them, carrying what its
            backgrounds give it. */
        makeHero = (game, hero, opts) => {
            const ch = {species:opts.species, backgrounds:opts.background ? [opts.background] : []},
                backgrounds = game.characterBackgrounds(ch),
                ids = backgrounds.map(b => b.id);
            if (!pkg.species.get(opts.species)) throw new Error('Simulation: unknown species ' + opts.species);
            if (opts.background && !ids.includes(opts.background)) {
                throw new Error('Simulation: a ' + opts.species + ' can\'t have the background ' + opts.background);
            }
            hero.inventory = {items:[]};
            game.makeCharacter(hero, {
                name:'Hero', description:'', ...ch, stats:{...game.baselineStats(opts.species, ids), ...opts.stats}
            });
            if (opts.items) {
                hero.inventory = {items:[]};
                for (const entry of opts.items) {
                    const [id, count = '1'] = entry.split(':'), [kind, quality] = id.split('+');
                    if (!pkg.items.get(kind)) throw new Error('Simulation: unknown item ' + kind);
                    if (quality && !pkg.qualities.get(quality)) throw new Error('Simulation: unknown quality ' + quality);
                    const it = game.makeItem(kind, Number(count));
                    if (quality) it.quality = quality;
                    game.addItem(hero, it, true);
                }
                game.equipAll(hero);
                game.settleCarried(hero); // (the rest where it carries things: Maynard, 12-15)
            }
            // (Its weapon's skill, trained and favored, unless told otherwise: a bow's, not
            // what it would hit with next to it)
            const held = game.equippedIn(hero, 'weapon'),
                weapon = (held && game.itemSkill(held)) ?? game.attackSkill(hero, null);
            for (const id of [opts.train ?? weapon, opts.favor ?? weapon]) {
                if (!pkg.skills.get(id)) throw new Error('Simulation: unknown skill ' + id);
            }
            game.trainSkill(hero, opts.train ?? weapon);
            game.favorSkill(hero, opts.favor ?? weapon);
        },
        
        /*  What the hero is: "human adventurer hunter: short bow, leather boots (bows 3*,
            dodge 1...)": its skills' levels, favored ones starred. */
        heroText = (game, hero) => [hero.species, ...game.backgroundIds(hero)].join(' ') + ': ' +
            (game.equipment(hero).map(it => game.itemName(it)).join(', ') || 'unarmed') + ' (' +
            game.shownSkills(hero).filter(id => game.isTrained(hero, id) && !pkg.skills.get(id).innate)
                .map(id => id + ' ' + game.skillLevel(hero, id) + (game.isFavored(hero, id) ? '*' : ''))
                .join(', ') + ')',
        
        /*  The hero bot's next action (see above). Returns whether it did something. */
        heroAct = (game, hero, tally, hold = false) => {
            const moves = game.legalMoves(hero),
                // (a move's hits: [{attacker, target}])
                attacks = moves.filter(m => m.attack && m.hits.some(h => h.target.owner === 'enemy')),
                hpOf = m =>
                    Math.min(...m.hits.map(h => h.target.vitals ? game.hpOf(h.target) : h.target.hp ?? Infinity));
            if (attacks.length) {
                const m = attacks.reduce((a, b) => hpOf(b) < hpOf(a) ? b : a);
                return game.playerAct(hero, m.x, m.y);
            }
            // Past the cells next to it: its weapon's reach or shot, or a throw, the most
            // damage it can expect (the weakest target on a tie)
            const expected = (t, attack) => {
                    const [min, max] = game.damageAgainst(hero, t, attack);
                    return game.hitChance(hero, t, {attack}) / 100 * (min + max) / 2;
                },
                options = [null, ...game.throwables(hero).filter(it => !it.equipped)].flatMap(throwing =>
                    game.attackTargets(hero, throwing)
                        .filter(c => c.target?.owner === 'enemy' && c.attack.dist > 1)
                        .map(c => ({c, throwing, value:expected(c.target, c.attack), hp:game.hpOf(c.target)}))),
                better = (a, b) => !a || b.value > a.value || (b.value === a.value && b.hp < a.hp),
                best = options.reduce((a, b) => (better(a, b) ? b : a), null);
            if (best && best.value > 0) {
                const done = game.playerAttack(hero, best.c.x, best.c.y, best.throwing);
                if (done) tally.shots++;
                return done;
            }
            if (hold) return false;
            const enemies = game.piecesOf('enemy'),
                near = c => Math.min(...enemies.map(e => hexDist(c, e))),
                now = near(hero),
                step = moves.filter(m => !m.attack).reduce((a, b) => !a || near(b) < near(a) ? b : a, null);
            return !!step && near(step) < now && game.playerAct(hero, step.x, step.y);
        },
        
        average = (rows, f) => rows.length ? rows.reduce((n, r) => n + f(r), 0) / rows.length : 0,
        round = (n, places=1) => Math.round(n * 10 ** places) / 10 ** places,
        percent = (a, b) => a + b ? round(100 * a / (a + b)) : 0;
    
    pkg.simulate = (options, callback) => {
        const opts = {...DEFAULTS, ...options};
        pkg.maps.loadMap(opts.map, map => {
            if (!map) throw new Error('Simulation: unknown map ' + opts.map);
            const spawnAttrs = pkg.SpawnGenerator.make(map.spawnGenerator.type, new pkg.Game(), map.spawnGenerator.attrs).attrs,
                table = spawnAttrs.challengeTable,
                // The map's rules and enemy AI, in an open arena (see fight)
                gameMap = {id:'simulation', name:'Simulation', rules:map.rules, objectives:[],
                    tileGenerator:pkg.Game.NO_MAP.tileGenerator, spawnGenerator:pkg.Game.NO_MAP.spawnGenerator,
                    enemyAI:{...map.enemyAI, attrs:{...map.enemyAI.attrs, ...opts.ai}}},
                rng = pkg.makeRng(opts.seed);
            opts.raise ??= spawnAttrs.enemyLevels ?? 0;
            if (!opts.groups && !table) {
                throw new Error('Simulation: map ' + opts.map + ' has no challengeTable; give groups');
            }
            const rows = opponents(opts, table).map(({name, pick}) => {
                const results = [], groups = {};
                for (let i = 0; i < opts.fights; i++) {
                    const id = pick(rng);
                    groups[id] = (groups[id] ?? 0) + 1;
                    results.push(fight(gameMap, id, opts, Math.floor(rng() * 1e9)));
                }
                const won = results.filter(r => r.outcome === 'won'),
                    sum = k => results.reduce((n, r) => n + r.tally[k], 0),
                    sumOf = k => results.reduce((n, r) => n + r[k], 0);
                return {
                    name, fights:results.length,
                    wins:won.length,
                    losses:results.filter(r => r.outcome === 'lost').length,
                    timeouts:results.filter(r => r.outcome === 'timeout').length,
                    winRate:round(100 * won.length / results.length),
                    turns:round(average(results, r => r.turns)),
                    hpLeft:round(average(won, r => r.hp)),
                    hpLeftPct:round(average(won, r => 100 * r.hp / r.maxHp)),
                    dealt:round(sum('dealt') / results.length),
                    taken:round(sum('taken') / results.length),
                    hits:percent(sum('hits'), sum('misses')),
                    theirHits:percent(sum('theirHits'), sum('theirMisses')),
                    shots:round(sum('shots') / results.length),
                    theirShots:round(sum('theirShots') / results.length),
                    theirFirst:round(average(results, r => r.tally.first ?? r.turns)),
                    hero:results[0]?.hero ?? '',
                    aiMs:round(sumOf('aiMs') / Math.max(1, sumOf('aiTurns')), 2),
                    ...opts.followers.length ? {followersLeft:round(average(results, r => r.followers), 2)} : {},
                    groups
                };
            });
            callback(rows);
        });
    };
})(hc);
