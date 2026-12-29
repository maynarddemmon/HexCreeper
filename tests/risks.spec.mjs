/* global wet */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Risks (see Risks.js; Maynard, 12-12: the AI and routing rework, parts 1 and 2): what a
    cell would cost a piece on average, its own; routes and advancing after a kill keeping
    off where it would hurt; squads weighing it (only where it could well kill them, out),
    and a prone crossbow lying low. Your core alone at (0, 0), max HP 1000, a 1.7 m
    human; wet(x, y, parts) puts liquid on a cell, still. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.fixMaxHp(c, 1000);
        Object.assign(g.gameMap.rules, {apPool:'10', bloodLoss:'0'});
        c.ap = g.apMax(c);
        window.wet = (x, y, parts) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:parts, still:true}));
    });
});

test('a cell\'s risk, a piece\'s own: immersion by depth, drowning by its Swimming, a gas, a harm you know of, slipping; lethal', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            round = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Math.round(100 * v) / 100 : v])),
            risk = (x, y, p = c) => round(g.riskAt(p, x, y)),
            creeper = g.addPiece('core', 'enemy', 9, 9, null, 'creeper');
        out.dry = risk(1, 0);
        // 170 mm of acid (half acid powder, 2-8 for its half: 1-4, one roll, 2.5 on average),
        // on the step in and at the turn's end
        wet(1, 0, {water:85000, acid_powder:85000});
        out.acid = [risk(1, 0), g.hurtsAt(c, 1, 0)];
        // Ichor (necrotic 1-3): a 0.8 mm film doesn't count as hurting a human (but see
        // heat.spec); 170 mm
        // is a roll's worth, 2; to a creeper (immune to necrotic), nothing at all
        wet(2, 0, {ichor:800});
        wet(3, 0, {ichor:170000});
        out.ichor = [g.hurtsAt(c, 2, 0), risk(3, 0), g.hurtsAt(creeper, 3, 0)];
        // 1.5 m of water: an even chance of failing to swim, the drowning's 3.5 then; its
        // exhaustion, a turn's recovery; sure, nothing. Tar, deep, can't be swum: lethal
        wet(4, 0, {water:1500000});
        Object.assign(g.gameMap.rules, {skillCheckMin:50, skillCheckMax:50});
        out.swim = [risk(4, 0), g.apRecovery(c) / 2];
        Object.assign(g.gameMap.rules, {skillCheckMin:100, skillCheckMax:100});
        out.sure = risk(4, 0);
        wet(5, 0, {tar:1500000});
        out.tar = risk(5, 0).lethal;
        // Choking spores (poison 1, at the turn's end), thick enough
        g.addGas(0, 2, 'choking_spores', 20);
        out.gas = risk(0, 2);
        // A harm you know of (its magnitude, less armor), on the step in; one you don't, nothing
        const f = {...g.makeFixture(0, -2, 'harm'), magnitude:3, pool:3};
        g.gameMap.fixtures.set(g.key(0, -2), f);
        out.harm = [risk(0, -2).enter];
        f.revealedAt = g.turn;
        out.harm.push(risk(0, -2).enter);
        // Slipping (a blood film, 5 mm: slip 15): its chance times standing up (1 action)
        g.gameMap.rules.slipChance = 'slip';
        wet(-2, 0, {blood:5000});
        out.slip = [risk(-2, 0), g.standUpCost(c)];
        // As many HP as it has left: lethal
        g.setHp(c, 2);
        out.low = risk(1, 0).lethal;
        return out;
    });
    expect(r.dry).toEqual({enter:0, stay:0, heat:0, ap:0, lethal:false});
    expect(r.acid).toEqual([{enter:2.5, stay:2.5, heat:0, ap:0, lethal:false}, true]);
    expect(r.ichor).toEqual([false, {enter:2, stay:2, heat:0, ap:0, lethal:false}, false]);
    expect(r.swim[0]).toEqual({enter:1.75, stay:1.75, heat:0, ap:r.swim[1], lethal:false});
    expect(r.sure).toEqual({enter:0, stay:0, heat:0, ap:0, lethal:false});
    expect(r.tar).toBe(true);
    expect(r.gas).toEqual({enter:0, stay:1, heat:0, ap:0, lethal:false});
    expect(r.harm).toEqual([0, 3]);
    expect(r.slip).toEqual([{enter:0, stay:0, heat:0, ap:r.slip[1] * 0.15, lethal:false}, r.slip[1]]);
    expect(r.low).toBe(true);
});

test('Go to keeps off where it would hurt the piece (it halts rather than take damage), but goes through a thin film of ichor if it must; slipping costs', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            route = (x, y) => g.routeTo(c, x, y)?.map(([cx, cy]) => cx + ',' + cy) ?? null;
        // Acid on (1, 0): to (2, 0), round it
        wet(1, 0, {water:85000, acid_powder:85000});
        out.round = route(2, 0);
        // Acid all round: jumped (Maynard, 12-23), but two cells of it: no route at all
        for (const [x, y] of g.neighbors(0, 0)) wet(x, y, {water:85000, acid_powder:85000});
        out.jumped = route(2, 0);
        const ring = hc.hex.disk(0, 0, 2).filter(q => hc.hexDist(q, {x:0, y:0}) === 2);
        for (const {x, y} of ring) wet(x, y, {water:85000, acid_powder:85000});
        out.none = route(4, 0);
        for (const {x, y} of ring) g.gameMap.terrain.delete(g.key(x, y));
        // A thin film of ichor hurts a little: round it if that's a step more, else straight
        // through (walls either side of it)
        for (const [x, y] of g.neighbors(0, 0)) g.gameMap.terrain.delete(g.key(x, y));
        wet(1, 0, {ichor:800});
        out.film = [route(2, 0).includes('1,0')];
        for (const [x, y] of g.neighbors(0, 0)) if (x !== 1 || y) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'stone_wall'));
        out.film.push(route(2, 0));
        return out;
    });
    expect(r.round).not.toContain('1,0');
    expect(r.round.at(-1)).toBe('2,0');
    expect(r.jumped).toEqual(['2,0']);
    expect(r.none).toBe(null);
    expect(r.film).toEqual([false, ['1,0', '2,0']]);
});

test('after a kill your piece advances unless the cell would hurt it: not into acid, but over a thin film of ichor', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            kill = (x, y) => {
                const e = g.addPiece('core', 'enemy', x, y);
                g.setHp(e, 1);
                c.ap = g.apMax(c);
                g.playerAct(c, x, y);
                return [c.x, c.y];
            };
        wet(1, 0, {water:85000, acid_powder:85000});
        out.push(kill(1, 0));
        wet(0, 1, {ichor:800});
        out.push(kill(0, 1));
        return out;
    });
    expect(r).toEqual([[0, 0], [0, 1]]);
});

test('squads by their own risks: creepers (immune to necrotic) go through ichor; goblins round it; a field by a squad\'s risk', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        // A band of deep ichor two cells wide (too wide to jump), x = 3 and 4, y = -4 to 4
        for (let y = -4; y <= 4; y++) {
            wet(3, y, {ichor:170000});
            wet(4, y, {ichor:170000});
        }
        const creeper = g.addPiece('core', 'enemy', 9, 9, null, 'creeper'),
            goblin = g.addPiece('core', 'enemy', 9, 8, null, 'goblin'),
            field = p => g.distanceField([c], 12, false, [], g.riskStepCost(p)),
            fc = field(creeper), fg = field(goblin);
        out.through = [fc.get(g.key(5, 0)), fg.get(g.key(5, 0)), fg.get(g.key(3, 0)) ?? null];
        out.squad = [g.riskStepCost([creeper, goblin])(3, 0), g.riskStepCost([creeper])(3, 0)];
        // One field for squads whose risks on the way are alike: a goblin's for another, not a
        // creeper's; nor for one that jumps higher
        const ai = g.gameMap.enemyAI, enemies = g.piecesOf('enemy'), fields = [],
            fieldTo = p => ai.fieldTo([c], [p], enemies, fields), other = g.addPiece('core', 'enemy', 9, 7, null, 'goblin'), leaper = g.addPiece('core', 'enemy', 9, 6, null, 'goblin');
        g.jumpHeightOf = p => p === leaper ? 2 : 1;
        out.shared = [fieldTo(goblin) === fieldTo(other), fieldTo(goblin) === fieldTo(creeper), fieldTo(goblin) === fieldTo(leaper), fields.length];
        // With nothing risky on the way, one for all that jump as high
        for (let y = -4; y <= 4; y++) for (const x of [3, 4]) g.gameMap.terrain.delete(g.key(x, y));
        fields.length = 0;
        out.plain = [fieldTo(goblin) === fieldTo(creeper), fieldTo(goblin) === fieldTo(leaper)];
        return out;
    });
    // (Through it, 5 steps; round its end, more; on it, never)
    expect(r.through[0]).toBe(5);
    expect(r.through[1]).toBeGreaterThan(5);
    expect(r.through[2]).toBe(null);
    expect(r.squad).toEqual([Infinity, 0]);
    expect(r.shared).toEqual([true, false, false, 3]);
    expect(r.plain).toEqual([true, false]);
});

test('what there is at a cell that could cost a piece something is looked for once (hazardsAt): the risks are as they are looking for each of them, none where it\'s harmless', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            // (Cells with each thing a risk could come of, a column of them each, bare ones between)
            put = (x, y, fields) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {still:true, ...fields})),
            kinds = hc.items.list().filter(k => k.fluid || k.loose).map(k => k.id), fixtures = hc.fixtures.list().filter(f => !f.inventory).map(f => f.id),
            solids = hc.solids.list().filter(s => s.composition).map(s => s.id), all = [];
        const at = i => [3 * (i % 30) - 45, 3 * Math.floor(i / 30) - 40];
        let n = 0;
        for (const kind of kinds) for (const ml of [60, 5000, 900000]) put(...at(n++), {mix:{[kind]:ml}});
        for (const gas of hc.gases.list()) for (const much of [3, 60]) g.addGas(...at(n++), gas.id, much);
        for (const f of fixtures) {
            const [x, y] = at(n++), made = g.makeFixture(x, y, f);
            made.revealedAt = 1;
            g.gameMap.fixtures.set(g.key(x, y), made);
        }
        for (const s of solids) put(...at(n++), {solid:s});
        const who = [c, ...['creeper', 'goblin', 'ogre'].map((id, i) => g.addPiece('core', 'enemy', 70 + i, 0, null, id))];
        const out = {harmless:0, risky:0, wrong:[]}, risksAt = (x, y) => who.filter(p => p.x !== x || p.y !== y).map(p => g.riskAt(p, x, y));
        for (let x = -50; x <= 50; x++) {
            for (let y = -44; y <= 30; y++) all.push([x, y, g.isHarmless(x, y), risksAt(x, y)]);
        }
        // (Each worked out the long way)
        g.hazardsAt = (x, y) => ({
            liquid:g.liquidOn(x, y), harms:g.liquidHarms(x, y), slip:g.slipAt(x, y), air:true, harm:true, cuts:true, wind:true, hot:true, charged:true
        });
        for (const [x, y, harmless, was] of all) {
            const risks = risksAt(x, y), any = risks.some(r => r.enter || r.stay || r.heat || r.ap || r.lethal);
            if (any) out.risky++;
            if (harmless) out.harmless++;
            if (harmless && any || JSON.stringify(risks) !== JSON.stringify(was)) out.wrong.push([x, y, g.surfaceAt(x, y)?.id, g.fixtureAt(x, y)?.subtype, risks, was]);
        }
        return {...out, cells:all.length};
    });
    expect(r.wrong).toEqual([]);
    expect(r.risky).toBeGreaterThan(50);
    expect(r.harmless).toBeGreaterThan(r.cells / 2);
});

test('squads weigh hazards: a cost by HP on their way, out only where lethal; in plans, round a puddle, through it to strike, never into what could kill', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ai = g.gameMap.enemyAI, out = {},
            goblin = g.addPiece('core', 'enemy', 9, 8, null, 'goblin'),
            band = parts => {
                for (let y = -40; y <= 40; y++) {
                    wet(3, y, parts);
                    wet(4, y, parts);
                }
            };
        // A band of shallow ichor two cells wide, too long to go round: through it, at a
        // cost (an HP worth harm / approach steps); 170 mm could kill a goblin: out
        band({ichor:40000});
        const r = g.riskAt(goblin, 3, 0),
            field = g.distanceField([c], 30, false, [], ai.hazardCost([goblin]));
        out.cost = [ai.hazardCost([goblin])(3, 0), Math.round(10 * (r.enter + r.stay) * ai.attrs.harm / ai.attrs.approach)];
        out.through = [field.get(g.key(5, 0)) > 5, field.get(g.key(5, 0)) < 30, g.riskStepCost([goblin])(3, 0)];
        band({ichor:170000});
        out.lethal = ai.hazardCost([goblin])(3, 0);
        for (let y = -40; y <= 40; y++) {
            g.gameMap.terrain.delete(g.key(3, y));
            g.gameMap.terrain.delete(g.key(4, y));
        }
        // A goblin (no sling) 3 steps off, 3 actions, where it has two cells next to the
        // core 2 steps off
        const twoWays = (x, y) => g.neighbors(0, 0).filter(([nx, ny]) => g.cellDist({x, y}, {x:nx, y:ny}) === 2).length >= 2;
        let start;
        for (let x = -3; x <= 3 && !start; x++) {
            for (let y = -3; y <= 3 && !start; y++) {
                if (g.cellDist({x, y}, c) === 3 && twoWays(x, y)) start = {x, y};
            }
        }
        Object.assign(goblin, {...start, ap:3 * g.actionCost(goblin)});
        goblin.inventory.items = [];
        const plan = () => {
            const f = g.distanceField([c], 30, true, [goblin], ai.hazardCost([goblin]));
            let x = goblin.x, y = goblin.y;
            const cells = [];
            for (const a of ai.planSquad([goblin], 3, f)) {
                if (a.attack) cells.push('hit');
                else if (a.dx !== undefined) cells.push((x += a.dx) + ',' + (y += a.dy));
            }
            return cells;
        };
        out.dry = plan();
        // Shallow acid where it struck from: another as near, if there is one
        const [ex, ey] = out.dry.at(-2).split(',').map(Number);
        wet(ex, ey, {water:10000, acid_powder:10000});
        out.round = [out.dry.at(-2), plan()];
        // On all round the core: through it, to strike
        for (const [x, y] of g.neighbors(0, 0)) wet(x, y, {water:10000, acid_powder:10000});
        out.strike = plan();
        // Deep enough to kill it: not at all
        for (const [x, y] of g.neighbors(0, 0)) wet(x, y, {water:100000, acid_powder:100000});
        const near = g.neighbors(0, 0).map(([x, y]) => x + ',' + y);
        out.deep = [g.riskAt(goblin, 1, 0).lethal, plan().some(k => near.includes(k))];
        return out;
    });
    expect(r.cost[0]).toBe(r.cost[1]);
    expect(r.cost[0]).toBeGreaterThan(0);
    expect(r.through).toEqual([true, true, Infinity]);
    expect(r.lethal).toBe(Infinity);
    expect(r.dry.length).toBe(3);
    expect(r.dry.at(-1)).toBe('hit');
    expect(r.round[1]).not.toContain(r.round[0]);
    expect(r.round[1].at(-1)).toBe('hit');
    expect(r.strike.at(-1)).toBe('hit');
    expect(r.deep).toEqual([true, false]);
});

test('an enemy prone with a crossbow and bolts stays down while none of your pieces is within 2 steps; else it stands up', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [],
            e = g.addPiece('core', 'enemy', 6, 0, null, 'goblin'),
            bow = g.makeItem('crossbow'), bolts = g.makeItem('bolt');
        e.inventory.items = [];
        g.addItem(e, bow, true);
        g.addItem(e, bolts, true);
        bow.equipped = true;
        const turn = () => {
            g.goProne(e);
            e.ap = g.apMax(e);
            g.standEnemiesUp();
            return g.isProne(e);
        };
        // Far off: it lies low; your core 2 steps off: it stands
        out.push(turn());
        e.x = 2;
        out.push(turn());
        // No bolts, far off: it stands
        e.x = 6;
        e.inventory.items = e.inventory.items.filter(it => it !== bolts);
        out.push(turn());
        return out;
    });
    expect(r).toEqual([true, false, false]);
});

test('followers and spawning by their own risks: a creeper follower takes ichor in its stride, not acid; creepers spawn in ichor, goblins don\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            f = g.addPiece('core', 'player', -1, 0, c.id),
            follows = () => {
                // (The way it would come after your core, a step east of it)
                g.gameMap.board.delete(g.key(c.x, c.y));
                c.x = 1;
                g.gameMap.board.set(g.key(1, 0), c.id);
                return g.followStep(f);
            };
        // (A creeper: immune to necrotic)
        g.giveProfile(f, null, 'creeper');
        g.setHp(f, Infinity);
        out.dry = follows();
        wet(0, 0, {ichor:170000});
        out.ichor = follows();
        wet(0, 0, {water:85000, acid_powder:85000});
        out.acid = follows();
        // Spawning: deep ichor on (6, 0); a creeper may be there, a goblin goes to the next spot
        g.gameMap.terrain.delete(g.key(0, 0));
        g.removePiece(f);
        wet(6, 0, {ichor:170000});
        const spawn = id => {
            const [p] = g.gameMap.spawnGenerator.spawnGroup(id, [[6, 0], [6, 4]]);
            g.removePiece(p);
            return [p.x, p.y];
        };
        out.spawn = [spawn('creeper'), spawn('goblin')];
        return out;
    });
    expect(r.dry).toEqual([0, 0]);
    expect(r.ichor).toEqual([0, 0]);
    expect(r.acid).not.toEqual([0, 0]);
    expect(r.spawn).toEqual([[6, 0], [6, 4]]);
});
