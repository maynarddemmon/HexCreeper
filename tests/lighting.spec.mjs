/*  Lighting fires, and torches (Maynard, 12-23; see Lighting.js): flint and steel's a Camping
    check, hard untrained; a flame's sure. A torch burns down while it's lit, keeps what it had
    left put out, can't be packed lit, and sets light to what it lies on. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, pick, verbBtn, endBtn, pointAtEnd, said, sayClosed, hexBtn} from './helpers.mjs';

/* global lay, hold, pack, ends, roll, verb, cell */ // (the page's: see beforeEach)

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        g.fixMaxHp(p, 100);
        p.inventory.items = [];
        delete p.skills.camping;
        p.ap = 100000;
        window.lay = (kind, n = 1, x = p.x + 1, y = p.y) => {
            const it = g.makeItem(kind, n);
            g.addItem(g.groundAt(x, y, true), it, true);
            return it;
        };
        window.hold = kind => {
            const it = g.makeItem(kind);
            g.stow(p, it, {hold:true, force:true});
            return it;
        };
        window.pack = (kind, into) => {
            const it = g.makeItem(kind);
            g.addItem(into, it, true);
            return it;
        };
        // The next roll of a d100 will be n
        window.roll = n => {g.combatRoll = () => (n - 0.5) / 100;};
        window.cell = (dx, dy = 0) => hc.verbs.cellKey(p.x + dx, p.y + dy);
        window.ends = (verb, role, other = null) => g.verbEnds(p, verb, role, other).map(e => [e.key, e.problem]);
        window.verb = (...args) => {
            p.ap = 100000;
            return g.playerVerb(p, ...args);
        };
    });
});

test('flint and steel: a Camping check, hard untrained, earning XP only trained, and only for a fire', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, flint = hold('flint_and_steel'), src = hc.verbs.itemKey(flint.id),
            torch = pack('torch', p), tgt = hc.verbs.itemKey(torch.id), thing = key => g.verbThing(p, key),
            xp = () => p.skills.camping?.xp ?? 0;
        g.settleCarried(p);
        lay('wood_scraps', 10);
        const odds = () => [tgt, cell(1)].map(key => g.lightChance(p, thing(src), thing(key)));
        out.untrained = odds();
        g.trainSkill(p, 'camping');
        out.trained = odds();
        delete p.skills.camping;
        out.expected = [-20, 1].map(level => [0.7, 0.35].map(c => {
            const value = level + g.skillAbility(p, 'camping');
            return Math.floor(100 / (1 + Math.exp(-0.07 * (value - 25 + 30 * c))));
        }));
        // Untrained, a miss, then a hit
        roll(99);
        out.missed = [verb('light', src, cell(1)), g.fireOn(p.x + 1, p.y)];
        roll(1);
        out.hit = [verb('light', src, cell(1)), g.fireOn(p.x + 1, p.y) > 30, xp(), g.verbProblem(p, 'light', src, cell(1))];
        // Trained: a torch earns nothing, a fire does
        g.trainSkill(p, 'camping');
        verb('light', src, tgt);
        out.torch = [torch.kind, xp()];
        lay('wood_scraps', 10, p.x - 1);
        verb('light', src, cell(-1));
        out.fire = [g.fireOn(p.x - 1, p.y) > 30, xp() > 0];
        // It isn't used up, but worn out it's no use
        g.setDurability(flint, 10);
        lay('wood_scraps', 10, p.x, p.y + 1);
        out.worn = [flint.kind, g.verbProblem(p, 'light', src, cell(0, 1))];
        return out;
    });
    expect(r.untrained).toEqual(r.expected[0]);
    expect(r.trained).toEqual(r.expected[1]);
    expect(r.untrained[0]).toBeLessThan(35);
    expect(r.missed).toEqual([true, 0]);
    expect(r.hit).toEqual([true, true, 0, 'alight']);
    expect(r.torch).toEqual(['burning_torch', 0]);
    expect(r.fire).toEqual([true, true]);
    expect(r.worn).toEqual(['flint_and_steel', 'worn-tool']);
});

test('what can be lit: what burns next to you, not where you stand, nor what\'s wet, nor stone; a torch, at a fire too', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, flint = hold('flint_and_steel'), src = hc.verbs.itemKey(flint.id);
        lay('wood_scraps', 5);
        lay('rock', 5, p.x - 1);
        lay('wood_scraps', 5, p.x);
        lay('wood_scraps', 5, p.x, p.y + 1);
        g.addToMix(p.x, p.y + 1, {water:20000});
        g.addToMix(p.x, p.y - 1, {oil:500});
        out.ends = ends('light', 'tgt', src);
        // A torch, at a fire on the ground (no lighter)
        p.inventory.items = [];
        out.nothing = ends('light', 'tgt');
        const torch = hold('torch'), tgt = hc.verbs.itemKey(torch.id);
        out.cold = ends('light', 'src', tgt);
        g.addGas(p.x + 1, p.y, 'fire', 60, true);
        out.at = ends('light', 'src', tgt);
        out.lit = [verb('light', cell(1), tgt), torch.kind, torch.held, g.lightOf(p)?.radius];
        return out;
    });
    const at = (dx, dy = 0) => page.evaluate(([dx, dy]) => cell(dx, dy), [dx, dy]);
    expect(r.ends.sort()).toEqual([[await at(0), 'here'], [await at(1), ''], [await at(0, -1), '']].sort());
    expect(r.nothing).toEqual([]);
    expect(r.cold).toEqual([]);
    expect(r.at).toEqual([[await at(1), '']]);
    expect(r.lit).toEqual([true, 'burning_torch', true, 6]);
});

test('a torch burns down while it\'s lit, dimming at the end, and keeps what\'s left put out; it can\'t be packed lit', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, sack = hold('small_sack'), torch = hold('torch'), key = hc.verbs.itemKey(torch.id);
        out.turns = g.decayTurnsLeft(g.makeItem('torch'));
        out.each = ['torch', 'burning_torch'].map(k => g.decayTurnsLeft(g.makeItem(k)));
        out.fresh = [g.decayTurnsLeft(torch), torch.decayAt ?? null, g.itemGlow(torch)];
        g.turn += 50;
        out.still = g.decayTurnsLeft(torch);
        g._lightTorch(p, torch);
        g.turn += 100;
        out.burnt = [g.decayTurnsLeft(torch), g.addProblem(sack, torch), g.itemGlow(torch).radius];
        out.out = [verb('snuff', key), torch.kind, g.decayTurnsLeft(torch), g.addProblem(sack, torch), g.lightOf(p)];
        g.turn += 100;
        out.kept = g.decayTurnsLeft(torch);
        // From the sack, it's lit in a free hand; with none, it can't be
        g.takeOut(p, torch);
        g.unequip(torch);
        g.addItem(sack, torch);
        out.packed = g.findItem(p, torch.id).holder === sack;
        const flame = hold('burning_torch'), flameKey = hc.verbs.itemKey(flame.id);
        out.full = [g.freeHands(p).length, g.verbProblem(p, 'light', flameKey, key)];
        g.takeOut(p, flame);
        g._lightTorch(p, torch);
        out.inHand = [torch.kind, torch.held, g.findItem(p, torch.id).holder === p, g.decayTurnsLeft(torch)];
        // Dim, then gone
        g.setDecayAt(torch, g.turn + 10);
        out.dim = [g.itemGlow(torch).radius < 6, g.itemGlow(torch).strength < 0.6];
        g.turn += 10;
        g.tickSchedule();
        out.gone = [g.countOf(p, 'burning_torch'), g.combatLog.at(-1)?.kind];
        return out;
    });
    // (However long it burns: Maynard tunes it; lit, as long as unlit)
    const {turns} = r, left = turns - 100;
    expect(r.each).toEqual([turns, turns]);
    expect(r.fresh).toEqual([turns, null, null]);
    expect(r.still).toBe(turns);
    expect(r.burnt).toEqual([left, 'lit', 6]);
    expect(r.out).toEqual([true, 'torch', left, '', null]);
    expect(r.kept).toBe(left);
    expect(r.packed).toBe(true);
    expect(r.full).toEqual([0, 'hands']);
    expect(r.inHand).toEqual(['burning_torch', true, true, left]);
    expect(r.dim).toEqual([true, true]);
    expect(r.gone).toEqual([0, 'torch-out']);
});

test('a burning torch on the ground lights what it lies on, and nothing on bare ground; water puts it out, lying or held', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, step = () => g.gasStep([g.gameMap]);
        const bare = lay('burning_torch', 1, 5, 0);
        lay('wood_scraps', 10, -5, 0);
        lay('burning_torch', 1, -5, 0);
        g.addToMix(0, 5, {water:20000});
        const wet = lay('burning_torch', 1, 0, 5);
        step();
        out.fires = [g.fireOn(5, 0), g.fireOn(-5, 0) > 30, g.fireOn(0, 5)];
        out.kinds = [bare.kind, wet.kind];
        for (let i = 0; i < 5; i++) step();
        out.burning = [g.fireOn(5, 0), g.fireOn(-5, 0) > 30];
        // Held, over its head in water
        const torch = hold('burning_torch');
        g.tendFlames();
        out.dry = torch.kind;
        g.addToMix(p.x, p.y, {water:2.5e6 * hc.TERRAIN_CELL_AREA});
        g.tendFlames();
        out.held = [torch.kind, g.combatLog.at(-1)?.kind];
        return out;
    });
    expect(r.fires).toEqual([0, true, 0]);
    expect(r.kinds).toEqual(['burning_torch', 'torch']);
    expect(r.burning).toEqual([0, true]);
    expect(r.dry).toBe('burning_torch');
    expect(r.held).toEqual(['torch', 'torch-doused']);
});

test('a torch is a poor club, and burns lit; thrown, it lands still burning; held as it dies, it falls beside the corpse', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, torch = hold('torch');
        delete torch.held; // (wielded)
        const dmg = () => g.damageRange ? Object.keys(hc.items.get(torch.kind).equip.damage) : null;
        out.skill = g.itemSkill(torch);
        out.unlit = dmg();
        g._lightTorch(p, torch);
        out.lit = dmg();
        out.weapon = g.equippedIn(p, 'weapon') === torch;
        out.throws = g.throwables(p).includes(torch);
        g.spendMissile(p, {kind:'thrown', item:torch}, 3, 0);
        const lies = g.groundAt(3, 0).inventory.items[0];
        out.thrown = [lies.kind, g.decayTurnsLeft(lies) > 290, !!lies.equipped, g.lightOf(p)];
        g.gameMap.ground.clear();
        const q = {...structuredClone(p), id:9999, x:-3, y:0, name:'Ana', vitals:undefined, inventory:{items:[]}};
        g.addItem(q, g.makeItem('burning_torch'), true);
        g.addItem(q, g.makeItem('torch'), true);
        g.leaveRemains(q);
        out.dead = g.groundAt(-3, 0).inventory.items.map(i => [i.kind.endsWith('corpse') ? 'corpse' : i.kind, (i.inventory?.items ?? []).map(x => x.kind)]);
        // In a chest or a sack whatever its limits, it goes out
        const sack = g.makeItem('small_sack');
        g.addItem(sack, g.makeItem('burning_torch'), true);
        out.forced = sack.inventory.items[0].kind;
        return out;
    });
    expect(r.skill).toBe('clubs');
    expect(r.unlit).toEqual(['bludgeoning']);
    expect(r.lit).toEqual(['bludgeoning', 'fire']);
    expect(r.weapon).toBe(true);
    expect(r.throws).toBe(true);
    expect(r.thrown).toEqual(['burning_torch', true, false, null]);
    expect(r.dead.sort()).toEqual([['burning_torch', []], ['corpse', ['torch']]]);
    expect(r.forced).toBe('torch');
});

test('swimming puts out what\'s held or worn, a torch and a lantern, on the step in; neither lights till it\'s out (Maynard, 12-30); a lantern lying in deep water goes out', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {},
            lamp = (it => {
                g.addItem(it, g.makeItem('oil', 400), true);
                return it;
            }),
            torch = hold('burning_torch'), lantern = lamp(hold('lantern')), lying = lamp(lay('lantern', 1, 0, 5)), dry = lamp(lay('lantern', 1, 5, 0)),
            lit = () => [torch.kind, !!g.itemGlow(lantern)];
        Object.assign(g.gameMap.rules, {apPool:'100', skillCheckMin:100, skillCheckMax:100});
        const deep = (x, y) => g.addToMix(x, y, {water:1.5e6 * hc.TERRAIN_CELL_AREA});
        deep(p.x + 1, p.y);
        deep(0, 5);
        out.before = lit();
        g.playerAct(p, p.x + 1, p.y);
        out.swims = g.mustSwim(p.x, p.y, g.heightOf(p));
        out.after = [...lit(), g.lightOf(p)];
        out.log = g.combatLog.filter(e => e.kind === 'torch-doused').map(e => e.what);
        const flint = pack('flint_and_steel', p);
        p.ap = 100000;
        out.why = [g.lampProblem(p, lantern.id), g.verbProblem(p, 'light', hc.verbs.itemKey(flint.id), hc.verbs.itemKey(torch.id))];
        g.burnLamps();
        out.lying = [!!g.itemGlow(lying), !!g.itemGlow(dry)];
        return out;
    });
    expect(r.before).toEqual(['burning_torch', true]);
    expect(r.swims).toBe(true);
    expect(r.after).toEqual(['torch', false, null]);
    expect(r.log.sort()).toEqual(['burning torch', 'lantern']);
    expect(r.why).toEqual(['lamp-water', 'torch-water']);
    expect(r.lying).toEqual([false, true]);
});

test('a burning torch on the ground can be put out from next to it, by its card in the Inventory (Maynard, 12-30), not from further off', async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    const [near, far] = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        return [lay('burning_torch'), lay('burning_torch', 1, p.x + 3)].map(it => it.id);
    });
    expect(await page.evaluate(ids => ids.map(id => hc.app.game.verbProblem(hc.app.game.getPlayerCore(), 'snuff', hc.verbs.itemKey(id))), [near, far]))
        .toEqual(['', 'missing']);
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    await pick(page, near);
    await expect(verbBtn(page, 'light', 'hex-item')).toHaveCount(0);
    await verbBtn(page, 'snuff', 'hex-item').click();
    await expect.poll(() => page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        return g.groundAt(p.x + 1, p.y).inventory.items.map(it => it.kind);
    })).toEqual(['torch']);
});

test('in the Inventory: Light… from either end, how likely in its sentence, Put out, and the turns left', async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    const ids = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), flint = hold('flint_and_steel'), torch = hold('torch');
        // (East and south-east)
        lay('wood_scraps', 5);
        lay('wood_scraps', 3, p.x, p.y + 1);
        roll(1);
        p.ap = 100000;
        return {flint:flint.id, torch:torch.id, turns:g.decayTurnsLeft(torch)};
    });
    const torch = () => page.evaluate(id => hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item.kind, ids.torch);
    await page.keyboard.press('i');
    await pick(page, ids.flint);
    await verbBtn(page, 'light').click();
    await expect(said(page)).toContainText('Light [something] with the flint and steel');
    // (And the wood on a hex, once it's looked at)
    await expect(page.locator('.hc-rag-abtn[data-end]')).toHaveText(['Light this']);
    await hexBtn(page, 1).hover();
    await pointAtEnd(page, ids.torch);
    await expect(said(page)).toContainText(/^Light the torch in your .+ with the flint and steel in your .+ \(\d+% to catch\)\./);
    await page.keyboard.press('Escape');
    // The torch, its card: with the one thing there is to light it, at once
    await pick(page, ids.torch);
    await expect(page.locator(`.hc-rag-card[data-card="${ids.torch}"]`)).toContainText(`Burns for ${ids.turns} more turns`);
    await expect(verbBtn(page, 'snuff')).toHaveCount(0);
    await verbBtn(page, 'light').click();
    await sayClosed(page);
    expect(await torch()).toBe('burning_torch');
    // A hex's wood, with either: the torch is sure
    await hexBtn(page, 1).click();
    await verbBtn(page, 'light', 'hex-item').click();
    await expect(said(page)).toContainText('Light the 5 wood scraps east of you with [something]');
    await pointAtEnd(page, ids.torch);
    await expect(said(page)).toContainText(/^Light the 5 wood scraps east of you with the burning torch in your right hand\. [^%]+$/);
    await endBtn(page, ids.torch).click();
    await expect.poll(() => page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        return g.fireOn(p.x + 1, p.y) > 20;
    })).toBe(true);
    await pick(page, ids.torch);
    await verbBtn(page, 'snuff').click();
    expect(await torch()).toBe('torch');
    const log = await page.evaluate(() => hc.app.game.combatLog.filter(e => e.kind === 'light').map(e => hc.logText.of ? hc.logText.of(e) : e.what));
    expect(log).toHaveLength(2);
});
