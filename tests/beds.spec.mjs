/*  Bedrolls (js/hc/model/Beds.js; Maynard, 1-2), and the straps on packs that carry them. */
/* global g, c, pack, strap, bed */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, openMenu, menuItem, sheetTab, invBtn, pick} from './helpers.mjs';

// A tired piece with a bedroll on a strap on its backpack: window.g, c, pack, strap, bed
const withBedroll = page => page.evaluate(() => {
    const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), mk = kind => g.makeItem(kind);
    c.inventory.items = [];
    c.ap = 900;
    Object.assign(window, {pack:mk('backpack'), strap:mk('carrying_strap'), bed:mk('bedroll')});
    for (const it of [pack, strap]) {
        g.addItem(c, it, true);
        g._equipIn(c, it);
    }
    g.addItem(strap, bed);
    g.piecesMoved();
    hc.view.draw();
});

test('a bedroll: 1.5 lb and 2 L of wool; a strap takes it, and a pack; a pack has room for a strap, a large one for two and half as much again', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await withBedroll(page);
    expect(await page.evaluate(() => {
        const k = id => hc.items.get(id), of = id => [k(id).weight, k(id).volume, k(id).inventory.volume, k(id).inventory.weight, k(id).slots],
            at = it => it.at.map(ref => hc.Slots.parse(ref)).map(({owner, id}) => [owner === 'item:' + pack.id, id]), out = {};
        out.bed = [k('bedroll').weight, k('bedroll').volume, k('bedroll').material];
        out.packs = ['small_backpack', 'backpack', 'large_backpack'].map(of);
        out.strap = [at(strap), g.findItem(c, bed.id).holder === strap];
        // (On the pack, not in it: it takes none of its room)
        out.room = [g.inventoryTotals(pack).capacity, g.addProblem(pack, g.makeItem('bedroll')), g.addProblem(strap, g.makeItem('spear'))];
        // (It comes off with the pack, the bedroll still on it)
        g.takeOut(c, pack);
        g.unequip(pack);
        out.off = [g.attachedTo(pack).map(it => it.kind), g.wornItems(c).length];
        // Two straps on a large one, and no third there
        const big = g.makeItem('large_backpack'), straps = [1, 2, 3].map(() => g.makeItem('carrying_strap'));
        for (const it of [big, ...straps]) {
            g.addItem(c, it, true);
            g._equipIn(c, it);
        }
        out.two = straps.map(s => hc.Slots.parse(s.at[0]).owner === 'item:' + big.id);
        return out;
    })).toEqual({
        bed:[680, 2000, 'wool'],
        packs:[[700, 1200, 12500, 12500, {'back.strap':1}], [1200, 2000, 25000, 25000, {'back.strap':1}], [1800, 3000, 37500, 37500, {'back.strap':2}]],
        strap:[[[true, 'back.strap']], true], room:[0, '', 'capacity'], off:[['carrying_strap'], 0], two:[true, true, false]
    });
});

test('laid out where it stands, for an action, and rolled up, back on its strap; not where there\'s something, nor in water, nor from under somebody', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await withBedroll(page);
    const r = await page.evaluate(() => {
        const out = {}, lying = () => g.fixtureAt(c.x, c.y)?.subtype ?? null, id = bed.id;
        bed.durability = 77;
        out.before = [g.bedAt(c), g.canBedroll(c), g.layBedProblem(c, bed)];
        c.ap = 200;
        out.lay = [g.playerBedroll(c), c.ap, lying(), g.findItem(c, id), g.bedAt(c), g.fixtureBlocks(c.x, c.y)];
        const other = g.makeItem('bedroll');
        g.addItem(pack, other);
        out.room = g.layBedProblem(c, other);
        // Saved and loaded, it's the same one
        const o = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(o);
        window.c = g.getPlayerCore();
        c.ap = 200;
        out.uses = g.useActions(c, c.x, c.y);
        out.roll = [g.playerBedroll(c), lying()];
        const back = g.findItem(c, id);
        out.back = [back?.holder.kind, back?.item.durability];
        // One lying on the ground beside it can be laid out too, but the menu's is the one it carries
        g.takeOut(back.holder, back.item);
        g.addItem(g.groundAt(c.x, c.y, true), back.item, true);
        out.ground = [g.layBedProblem(c, back.item), g.bedChoice(c).item.id === other.id];
        // In water
        g.addItem(g.groundAt(c.x, c.y, true), back.item, true);
        const real = g.liquidOn;
        g.liquidOn = () => ({fluids:{water:1000}, mm:5});
        out.wet = g.layBedProblem(c, back.item);
        g.liquidOn = real;
        // Somebody else on it: not from beside it
        c.ap = 900;
        g.playerBedroll(c);
        const [x, y] = [c.x, c.y], [nx, ny] = g.neighbors(x, y).find(([a, b]) => g.isOpen(a, b) && !g.pieceAt(a, b)),
            q = g.addPiece('core', 'player', nx, ny);
        q.ap = 900;
        out.beside = [!!g.bedToRoll(q, x, y)];
        out.log = g.combatLog.filter(e => /^bed-/.test(e.kind)).map(e => hc.logText.logEntry(e).replace(/^.*?(lays|rolls)/, '$1'));
        return out;
    });
    expect(r).toEqual({
        before:[null, true, ''], lay:[true, 100, 'bedroll', null, {item:'bedroll', rest:0.5, sleep:2}, false], room:'bed-room',
        uses:['roll-bed'], roll:[true, null], back:['carrying_strap', 77], ground:['', true], wet:'bed-wet', beside:[false],
        // (The log's not saved)
        log:['rolls up the bedroll.', 'lays out the bedroll.']
    });
});

test('on one, a rest lifts weariness, half as fast as sleep does, and goes on till there\'s none; sleep lifts it twice as fast; elsewhere a rest lifts none', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await withBedroll(page);
    const r = await page.evaluate(() => {
        const UNIT = 100, turn = (fn, on) => {
                const b = g.needBounds(c, 'fatigue');
                g.changeWeariness(c, 1e9);
                g.changeWeariness(c, -g.weariness(c));
                g.changeNeed(c, 'fatigue', -1e9);
                g.changeNeed(c, 'fatigue', (b.lower + b.upper) / 2);
                g.changeWeariness(c, 50 * UNIT);
                const was = [g.weariness(c), g.needValue(c, 'fatigue')];
                if (on) g.playerBedroll(c);
                g[fn](c);
                const out = [was[0] - g.weariness(c), g.needValue(c, 'fatigue') > was[1]];
                if (on) g.playerBedroll(c);
                return out;
            }, [plain, rest, slept] = [turn('restTurn'), turn('restTurn', true), turn('sleepTurn', true)], sleep = turn('sleepTurn');
        // At its upper, with weariness left: on a bed the rest goes on, off it, it's done
        const on = bedded => {
            const {upper} = g.needBounds(c, 'fatigue');
            g.changeWeariness(c, -g.weariness(c));
            g.changeNeed(c, 'fatigue', upper - g.needValue(c, 'fatigue'));
            g.changeWeariness(c, 1 * UNIT);
            if (bedded) g.playerBedroll(c);
            g.startResting(c);
            g.restTurn(c);
            const out = [g.isResting(c)];
            g.changeWeariness(c, -g.weariness(c));
            if (g.isResting(c)) g.restTurn(c);
            return [...out, g.isResting(c)];
        };
        return {plain, sleep:sleep[0] > 0, rest:rest[0] / sleep[0], slept:slept[0] / sleep[0], eases:[rest[1], slept[1]], ends:[on(false), on(true)]};
    });
    expect(r.plain).toEqual([0, true]);
    expect([r.sleep, r.eases, r.ends]).toEqual([true, [true, true], [[false, false], [true, false]]]);
    expect(r.rest).toBeCloseTo(0.5, 1);
    expect(r.slept).toBeCloseTo(2, 1);
});

test('from the piece menu (Shift+N), and the Inventory: Lay out on its card, and Roll up on the hex\'s', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await withBedroll(page);
    const lying = () => page.evaluate(() => hc.app.game.fixtureAt(c.x, c.y)?.subtype ?? null), id = await page.evaluate(() => bed.id);
    await openMenu(page);
    await menuItem(page, T('btn-lay-bed')).click();
    expect(await lying()).toBe('bedroll');
    await page.evaluate(() => {c.ap = 900;});
    await openMenu(page);
    await expect(menuItem(page, T('btn-roll-bed'))).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+N');
    expect(await lying()).toBe(null);
    await page.evaluate(() => {c.ap = 900;});
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await pick(page, id);
    await invBtn(page, id, 'lay').click();
    await expect.poll(lying).toBe('bedroll');
});
