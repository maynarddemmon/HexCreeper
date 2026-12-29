/* global hold, far, rise */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, readData, T} from './helpers.mjs';

/*  Vaulting (Maynard, 12-29; see js/hc/model/Vaulting.js): with a pole in a hand, a piece
    takes higher steps without a climb, and can jump a hex further, over things twice as high,
    but not again for some turns. The core alone at (0, 0) on a cleared board, as high as it can
    jump 0.8 m, its step 0.4; hold(kind) puts one of kind in its hands, alone. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        Object.assign(g.gameMap.rules, {apPool:'10', jumpHeight:'0.8', stepHeight:'0.4', jumpExhaustion:'1'});
        c.stats.str = 14;
        c.ap = g.apMax(c);
        window.hold = kind => {
            c.inventory.items = [];
            if (!kind) return null;
            const it = g.makeItem(kind);
            g.addItem(c, it, true);
            g.playerEquip(c, it.id);
            c.ap = g.apMax(c);
            return it;
        };
        window.rise = (x, y, m) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:Math.round(10 * m)}));
        window.far = () => g.jumpTargets(c).reduce((n, q) => Math.max(n, hc.hex.dist(q, c)), 0);
    });
});

test('the data: polearms, the quarterstaff and the two poles; only the collapsible one goes in a pack; tinkers make it', () => {
    const {items} = readData('items.json5', {real:true}), {crafts} = readData('recipes.json5', {real:true}),
        poles = Object.keys(items).filter(id => items[id].pole);
    expect(poles.sort()).toEqual(['collapsible_pole', 'pike', 'quarterstaff', 'spear', 'ten_foot_pole']);
    expect(poles.filter(id => !items[id].bulky)).toEqual(['collapsible_pole']);
    expect([items.ten_foot_pole.material, items.collapsible_pole.material]).toEqual(['oakwood', 'brass']);
    expect(items.collapsible_pole.value).toBeGreaterThan(20 * items.ten_foot_pole.value);
    expect([crafts.collapsible_pole.skill, crafts.collapsible_pole.into]).toEqual(['tinkering', ['collapsible_pole']]);
});

test('with a pole in hand, a step twice as high takes no climb, four times with High Vaulter; on its back, or lying prone, no; an enemy\'s too', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, step = () => Math.round(100 * g.stepHeightOf(c)) / 100;
        out.none = step();
        out.kinds = ['spear', 'pike', 'ten_foot_pole', 'collapsible_pole', 'quarterstaff', 'long_sword'].map(kind => (hold(kind), step()));
        // (Only held, beside a sword; and on a strap)
        hold('long_sword');
        const pole = g.makeItem('ten_foot_pole'), strap = g.makeItem('carrying_strap');
        g.addItem(c, pole, true);
        g.stow(c, pole, {hold:true, force:true});
        out.held = [step(), !!g.equippedIn(c, 'weapon')];
        hold('carrying_strap');
        g.addItem(c.inventory.items[0], g.makeItem('spear'), true);
        out.strap = [step(), strap.kind === 'carrying_strap'];
        hold('spear');
        // A ledge 0.7 m up: no climb
        rise(1, 0, 0.7);
        out.climbs = [g.climbsOf([[c.id, 1, 0]]).length, (hold(null), g.climbsOf([[c.id, 1, 0]]).length)];
        hold('spear');
        c.traits = ['high_vaulter'];
        out.trait = step();
        c.traits = [];
        g.addEffect(c, 'prone', 1);
        out.prone = step() < 0.41;
        const e = g.addPiece('core', 'enemy', 3, 0, null, 'goblin'), it = g.makeItem('spear');
        g.addItem(e, it, true);
        g._equipIn(e, it);
        out.enemy = [!!g.poleOf(e), g.canVault(e)];
        return out;
    });
    expect(r).toEqual({none:0.4, kinds:[0.8, 0.8, 0.8, 0.8, 0.8, 0.4], held:[0.8, true], strap:[0.4, true], climbs:[0, 1], trait:1.6, prone:true,
        enemy:[true, true]});
});

test('with a pole, it vaults: three hexes, four with Far Vaulter, over what\'s twice as high as it jumps, three times with High Vaulter; not again for vaultRefresh turns, but it can jump', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            at = (x, y) => g.jumpTargets(c).find(q => q.x === x && q.y === y), vaults = (x, y) => (q => q ? !!q.vault : null)(at(x, y));
        out.none = [g.jumpTargets(c).length, far()];
        hold('spear');
        out.pole = [g.jumpTargets(c).length, far(), vaults(2, 0), vaults(3, 0)];
        c.traits = ['far_vaulter'];
        out.far = [g.jumpTargets(c).length, far()];
        c.traits = [];
        // Over a wall of rock 1.5 m high: twice 0.8 will do, and the jump's a vault; 2 m, only
        // with the trait
        const wall = m => {for (const [x, y] of [[1, 0], [1, -1], [0, 1], [2, -1], [2, 0], [1, 1]]) rise(x, y, m);};
        wall(1.5);
        out.over = [vaults(3, 0), (hold(null), vaults(3, 0))];
        hold('spear');
        wall(2);
        out.higher = [vaults(3, 0), (c.traits = ['high_vaulter'], vaults(3, 0))];
        c.traits = [];
        // (Two hexes off, over one of them: a vault too)
        g.gameMap.terrain.clear();
        rise(1, 0, 1.5);
        out.near = [vaults(2, 0), vaults(-2, 0)];
        // Never through a real wall
        for (const [x, y] of [[1, 0], [1, -1], [0, 1]]) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'granite'));
        out.wall = [vaults(2, 0), vaults(3, 0)];
        g.gameMap.terrain.clear();
        g.playerJump(c, 3, 0);
        out.did = [c.x, c.y, g.effectOn(c, 'vaulted')?.countdown > 0, g.canVault(c)];
        c.x = 0;
        c.effects = c.effects.filter(e => e.id === 'vaulted');
        c.ap = g.apMax(c);
        out.after = [far(), g.canJump(c)];
        // (A jump it could make without the pole isn't a vault)
        c.effects = [];
        g.jumpPiece(c, 2, 0);
        out.jump = !!g.effectOn(c, 'vaulted');
        return out;
    });
    expect(r).toEqual({none:[12, 2], pole:[30, 3, false, true], far:[54, 4], over:[true, null], higher:[null, true], near:[true, false],
        wall:[null, null], did:[3, 0, true, false], after:[2, true], jump:false});
});

test('it vaults over a chasm two wide, by Jump, not by a click on the board', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        hold('spear');
        for (const x of [1, 2]) for (let y = -6; y <= 6; y++) g.gameMap.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm', g.gameMap));
        g.selectedId = g.getPlayerCore().id;
        hc.app.centerOn(false);
        hc.view.render(performance.now());
    });
    const [x, y] = await cellOnPage(page, 3, 0),
        where = () => page.evaluate(() => (c => [c.x, c.y])(hc.app.game.getPlayerCore()));
    expect(await page.evaluate(() => !!hc.view.jumpAt(hc.app.game.getPlayerCore(), {x:3, y:0}))).toBe(false);
    await page.keyboard.press('j');
    await expect(page.locator('body')).toContainText(T('status-vault').slice(0, 30));
    await page.mouse.click(x, y);
    await expect.poll(where).toEqual([3, 0]);
});

test('the sheet says how high and far it vaults, with a pole in hand', async ({page}) => {
    await page.evaluate(() => {hold('spear');});
    await page.keyboard.press('i');
    await page.getByText('Character', {exact:true}).first().click();
    const row = page.locator('body').getByText('1.60 m, 3 hexes');
    await expect(row).toHaveCount(1);
});

test('an enemy with a pole vaults a chasm two wide to get at you, by its squad\'s distances and its plan; one without doesn\'t; nor does a squad\'s field count it if one of it can\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ai = g.gameMap.enemyAI, out = {},
            foe = (x, kind) => {
                const e = g.addPiece('core', 'enemy', x, 0, null, 'goblin'), it = g.makeItem(kind);
                e.inventory = {items:[]};
                e.stats.str = 14;
                g.addItem(e, it, true);
                g._equipIn(e, it);
                e.noticed = e.aware = true;
                g.setUnaware?.([e], null);
                e.ap = g.apMax(e);
                return e;
            },
            field = squad => g.distanceField([c], 40, true, squad, null, ai.jumpOf(squad)),
            to = squad => field(squad).get(g.key(squad[0].x, squad[0].y)) ?? null;
        g.fixMaxHp(c, 1000);
        // The chasm at 1 and 2 east, all the way down the board and a long way up it
        for (let y = -45; y <= 45; y++) for (const x of [2, 3]) g.gameMap.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm', g.gameMap));
        const pike = foe(6, 'pike'), club = foe(7, 'club');
        out.field = [to([pike]), to([club]), to([pike, club])];
        // (Marching: it comes up to the edge, and over)
        const f = field([pike]);
        for (let i = 0; i < 6 && pike.x > 3; i++) {
            pike.ap = g.apMax(pike);
            pike.effects = pike.effects?.filter(e => e.id === 'vaulted') ?? [];
            ai.marchPiece(pike, f, [c]);
        }
        out.march = [pike.x < 2, !!g.effectOn(pike, 'vaulted')];
        // By its plan, near you
        g.removePiece(pike);
        g.removePiece(club);
        const near = foe(4, 'quarterstaff'), plan = ai.planSquad([near], 1, field([near]), 0);
        out.plan = plan.filter(a => a.jump).length;
        g.removePiece(near);
        const no = foe(4, 'club');
        out.not = ai.planSquad([no], 1, field([no]), 0).some(a => a.jump);
        return out;
    });
    expect(r.field[0]).toBeLessThan(10);
    expect(r.field.slice(1)).toEqual([null, null]);
    expect(r).toMatchObject({march:[true, true], plan:1, not:false});
});
