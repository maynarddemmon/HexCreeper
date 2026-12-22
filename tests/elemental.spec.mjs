import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, T} from './helpers.mjs';

/*  What bears fire and cold (Maynard, 12-22): the hobgoblins, orcs and ogres of the fire and
    ice caverns, each its kin but for a few points of resistance (the traits fire_born and
    ice_born) and its picture's color; and the rings of fire and ice, sold in the general store
    for about 500 gold (an item's equip.resistance). */
const KIN = ['hobgoblin', 'hobgoblin_reaver', 'hobgoblin_spearman', 'hobgoblin_pikeman', 'orc', 'orc_reaver', 'orc_archer', 'orc_spearman', 'ogre'];

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
});

test('the fire and ice kinds: each as its kin is, with 2 to 4 resistance to its own; lava beside it is nothing to a fire one; its picture its kin\'s, washed', async ({page}) => {
    const r = await page.evaluate(KIN => {
        const g = hc.app.game, out = [], rolls = new Set();
        for (const [el, type, other] of [['fire', 'fire', 'cold'], ['ice', 'cold', 'fire']]) {
            for (const id of KIN) {
                const kin = hc.enemies.get(id), own = hc.enemies.get(el + '_' + id), bad = [];
                if (!own) {
                    out.push(el + '_' + id + ' missing');
                    continue;
                }
                for (const k of ['level', 'fixedHp', 'hp', 'xp', 'stats', 'trained', 'favored', 'backgrounds', 'items']) {
                    if (JSON.stringify(own[k]) !== JSON.stringify(kin[k])) bad.push(k);
                }
                const p = g.addPiece('core', 'enemy', 5, 5, null, el + '_' + id), n = g.resistanceFor(p, type), q = g.addPiece('core', 'enemy', -5, 5, null, id);
                rolls.add(n);
                if (!(n >= 2 && n <= 4 && Number.isInteger(n))) bad.push(type + ' ' + n);
                if (g.resistanceFor(p, other) !== 0 || g.resistanceFor(q, type) !== 0) bad.push('more');
                // (What its kin resists, it does)
                if (g.resistanceFor(p, 'poison.mold') !== g.resistanceFor(q, 'poison.mold')) bad.push('mold');
                const sp = hc.species.get(p.species);
                if (!sp.images.length || !sp.images.every((path, i) => path.replace(/#[0-9a-f]{6}$/, '') === hc.species.get(q.species).images[i] && path.includes('#'))) bad.push('picture');
                g.removePiece(p);
                g.removePiece(q);
                if (bad.length) out.push([el + '_' + id, ...bad]);
            }
        }
        for (const q of hc.hex.disk(4, 0, 1)) if (q.x !== 4 || q.y) g.gameMap.terrain.set(g.key(q.x, q.y), g.makeTerrain(q.x, q.y, {mix:{lava:1000000}, still:true}));
        const heat = id => g.riskAt(g.probeOf(id), 4, 0).heat;
        return {out, rolls:[...rolls].sort(), heat:[heat('orc') > 0.5, heat('fire_orc'), heat('ice_orc') > 0.5]};
    }, KIN);
    expect(r).toEqual({out:[], rolls:[2, 3, 4], heat:[true, 0, true]});
});

test('they\'re what\'s waiting in their own caverns: no plain hobgoblins, orcs or ogres there, nor goblins or kobolds in the fire', async () => {
    const {enemies, enemyGroups} = readData('entities.json5', {real:true}),
        // What a table's name comes to, every enemy in it
        within = id => {
            if (enemies[id]) return [id];
            const walk = node => typeof node === 'string' ? within(node) : Object.entries(node).flatMap(([k, kids]) => [...within(k), ...kids.flatMap(walk)]);
            return enemyGroups[id].members.flatMap(walk);
        };
    for (const el of ['fire', 'ice']) {
        for (const n of [1, 2, 3]) {
            const {spawnGenerator} = readData(`gamemap/${el}_caverns_${n}.json5`, {real:true}),
                ids = new Set(spawnGenerator.challengeTable.flatMap(row => Object.keys(row.table).flatMap(within)));
            expect([...ids].filter(id => el === 'fire' ? !id.startsWith('fire_') : /^(hobgoblin|orc|ogre)/.test(id))).toEqual([]);
            expect([...ids].some(id => id.startsWith(el + '_ogre'))).toBe(true);
        }
    }
});

test('the rings: in the general store, about 500 gold; worn, 3 resistance to fire or cold, one on each hand adding up, gone when it\'s off; the sheet and the ring\'s card say so', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            store = g.makeFixture(1, 0, 'store_counter'), stock = id => store.inventory.items.find(it => it.kind === id);
        out.price = ['ring_of_fire', 'ring_of_ice'].map(id => stock(id) && g.tradePrice(c, stock(id), 1, 'buy'));
        const give = id => {
                const it = g.makeItem(id);
                c.inventory.items.push(it);
                return it;
            },
            res = () => [g.resistanceFor(c, 'fire'), g.resistanceFor(c, 'cold')];
        c.ap = 100;
        const fire = give('ring_of_fire'), ice = give('ring_of_ice'), more = give('ring_of_fire');
        out.none = res();
        g.playerEquip(c, fire.id);
        out.fire = res();
        c.ap = 100;
        g.playerEquip(c, ice.id);
        out.both = res();
        c.ap = 100;
        g.playerEquip(c, ice.id, true);
        c.ap = 100;
        g.playerEquip(c, more.id);
        out.two = res();
        // Beside lava: nothing
        for (const q of g.neighbors(c.x, c.y)) g.gameMap.terrain.set(g.key(...q), g.makeTerrain(...q, {mix:{lava:1000000}, still:true}));
        out.heat = g.feelHeat(c);
        c.ap = 100;
        g.selectedId = c.id;
        hc.view.draw();
        return out;
    });
    for (const p of r.price) expect(Math.abs(p - 500)).toBeLessThan(25);
    expect(r).toMatchObject({none:[0, 0], fire:[3, 0], both:[3, 3], two:[6, 0], heat:0});
    await page.keyboard.press('h');
    await expect(page.getByText(T('sheet-resistance'), {exact:true}).locator('xpath=..')).toContainText('fire 6');
    await page.keyboard.press('i');
    await page.locator('.hc-rag').getByText('ring of ice').first().click();
    await expect(page.locator('.hc-rag')).toContainText('Resistance, worn: cold 3');
});
