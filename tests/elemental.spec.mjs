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

/*  The crystal caverns' (Maynard, 12-23): orcs and ogres that acid doesn't hurt, storm ones
    (shock: 3 resistance to it, 1 or 2 of it with each blow they strike) and howling ones
    (sonic: 3 resistance, and an attack of their own, 1 to 4 sonic, for half a point, then not
    again for 3 to 6 turns). */
const CRYSTAL_KIN = ['orc', 'orc_reaver', 'orc_archer', 'orc_spearman', 'ogre'];

test('the storm and howling kinds: each as its kin is; acid does nothing to them; 3 resistance to shock or sonic, none to the other', async ({page}) => {
    const r = await page.evaluate(KIN => {
        const g = hc.app.game, out = [];
        for (const [el, type, other] of [['shock', 'shock', 'sonic'], ['sonic', 'sonic', 'shock']]) {
            for (const id of KIN) {
                const kin = hc.enemies.get(id), own = hc.enemies.get(el + '_' + id), p = g.addPiece('core', 'enemy', 5, 5, null, el + '_' + id);
                for (const k of ['level', 'hp', 'xp', 'stats', 'trained', 'favored', 'items']) {
                    if (JSON.stringify(own[k]) !== JSON.stringify(kin[k])) out.push(own.id + ' ' + k);
                }
                if (g.immunityFor(p, 'acid') !== 100 || g.resistanceFor(p, type) !== 3 || g.resistanceFor(p, other) !== 0 || g.resistanceFor(p, 'blast') !== 0) out.push(own.id);
                g.removePiece(p);
            }
        }
        // (Standing deep in the worst acid there is)
        g.gameMap.terrain.set(g.key(4, 0), g.makeTerrain(4, 0, {mix:{vitriol:900000}, still:true}));
        const risk = id => g.riskAt(g.probeOf(id), 4, 0).stay;
        return {out, risk:[risk('orc') > 10, risk('shock_orc'), risk('sonic_ogre')]};
    }, CRYSTAL_KIN);
    expect(r).toEqual({out:[], risk:[true, 0, 0]});
});

test('a storm orc\'s blows do 1 or 2 shock more, with a weapon or none, its shots and throws nothing more; shock resistance stops it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), parts = (p, a) => g.damageParts(p, a).map(d => d.type + ' ' + d.raw.join('-')),
            of = id => g.addPiece('core', 'enemy', 1, 0, null, id), out = {};
        const orc = of('shock_orc');
        out.sword = parts(orc).at(-1);
        out.kinds = parts(orc).length;
        g.unequip(g.equippedIn(orc, 'weapon'));
        out.bare = parts(orc);
        g.removePiece(orc);
        const archer = of('shock_orc_archer'), ammo = g.findAmmo(archer, ['arrow']);
        out.shot = parts(archer, {kind:'ranged', ammo}).some(s => s.startsWith('shock'));
        const boots = g.makeItem('boots_of_shock_resistance');
        g.unequip(g.equippedIn(archer, 'weapon'));
        const bare = g.damageAgainst(archer, c);
        g.removePiece(archer); // (or it's its turn, once they're on)
        c.inventory.items.push(boots);
        c.ap = 100;
        g.playerEquip(c, boots.id);
        out.worn = [g.resistanceFor(c, 'shock'), bare[1] - g.damageAgainst(archer, c)[1] >= 2];
        return out;
    });
    expect(r).toEqual({sword:'shock 1-2', kinds:2, bare:['bludgeoning 1-3', 'shock 1-2'], shot:false, worn:[3, true]});
});

test('a howler\'s howl: 1 to 4 sonic, for half a point, aimed as a dart is; then not again for 3 to 6 turns; kept with the game', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, waits = new Set(), did = new Set(),
            p = g.addPiece('core', 'enemy', c.x + 3, c.y, null, 'sonic_orc'), a = g.innateAttacks(p)[0],
            howl = () => g.enemyAttack(p, c.x, c.y, null, 'howler');
        // (It knocks nobody back here: see crystals.spec)
        g.gameMap.rules.knockBack = '0';
        g.fixMaxHp(c, 1000);
        out.kit = g.enemyKits(p).filter(k => k.innate).map(k => [k.src, k.count, k.cost, k.reach === 2 * g.throwIncrements(p)]);
        out.attack = [a.name, g.damageRange(p, {kind:'innate', innate:a}).join('-')];
        const dart = g.accuracyOf(p, {kind:'thrown', item:g.makeItem('dart'), adj:0});
        out.aim = g.accuracyOf(p, {kind:'innate', innate:a, adj:0}) === dart;
        for (let n = 0; n < 60; n++) {
            p.ap = 100;
            p.cooldowns = {};
            const was = g.combatLog.length;
            if (!howl()) return 'no howl';
            if (p.ap !== 50) out.ap = p.ap;
            waits.add(p.cooldowns.howler - g.turn);
            for (const e of g.combatLog.slice(was)) if (e.kind === 'hit' && !e.crit) did.add(e.dmg);
        }
        out.waits = [...waits].sort();
        out.did = [...did].sort();
        // (Not till it's ready)
        p.ap = 200;
        g.turn = p.cooldowns.howler - 1;
        out.early = [howl(), g.enemyKits(p).some(k => k.innate)];
        g.turn++;
        out.ready = [g.enemyKits(p).some(k => k.innate), howl()];
        // (Next to it, it can't)
        p.cooldowns = {};
        const q = g.addPiece('core', 'enemy', c.x + 1, c.y, null, 'sonic_orc');
        out.close = g.enemyAttack(q, c.x, c.y, null, 'howler');
        p.cooldowns = {howler:g.turn + 4};
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const again = g.pieces.get(p.id);
        out.saved = again.cooldowns.howler - g.turn;
        return out;
    });
    expect(r).toEqual({
        kit:[['innate:howler', 1, 50, true]], attack:['howl', '1-4'], aim:true, waits:[3, 4, 5, 6], did:[1, 2, 3, 4],
        early:[false, false], ready:[true, true], close:false, saved:4
    });
});

test('the AI howls as it comes, and strikes or moves with the rest of its points; with only half a point, it howls', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.fixMaxHp(c, 100);
        for (const ap of [150, 50]) {
            const p = g.addPiece('core', 'enemy', c.x + 3, c.y, null, 'sonic_orc'), from = [p.x, p.y];
            g.unequip(g.equippedIn(p, 'weapon'));
            p.ap = ap;
            for (const e of g.allPiecesOf('enemy')) if (e !== p) g.removePiece(e);
            g.gameMap.enemyAI.takeTurn();
            out.push([!!p.cooldowns?.howler, p.ap < 50, (p.x !== from[0] || p.y !== from[1]) === ap > 100]);
            g.removePiece(p);
        }
        return out;
    });
    expect(r).toEqual([[true, true, true], [true, true, true]]);
});

test('the necklace, helm and boots in the store: 3 resistance to acid, sonic or shock, the helm and boots armored as the plain ones', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            // (Each at the shop for its kind: Maynard, 12-24)
            stock = ['store_counter', 'blacksmith_counter', 'leather_counter'].flatMap(k => g.makeFixture(1, 0, k).inventory.items);
        c.ap = 900;
        c.stats.str = 14;
        return ['necklace_of_acid_resistance', 'helm_of_sonic_resistance', 'boots_of_shock_resistance'].map((id, i) => {
            const it = stock.find(s => s.kind === id), type = ['acid', 'sonic', 'shock'][i], price = it && g.tradePrice(c, it, 1, 'buy'),
                plain = [null, 'iron_helm', 'leather_boots'][i], armor = k => k && JSON.stringify(hc.items.get(k).equip.armor);
            const mine = g.makeItem(id);
            c.inventory.items.push(mine);
            const did = g.playerEquip(c, mine.id);
            return [did, g.resistanceFor(c, type), price >= 340 && price <= 700, !plain || armor(id) === armor(plain)];
        });
    });
    expect(r).toEqual([[true, 3, true, true], [true, 3, true, true], [true, 3, true, true]]);
});

test('vitriol: twice as strong as acid, orange, and glows; thinned with water, acid, then acidic water', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            harm = mix => {
                g.gameMap.terrain.set(g.key(3, 0), g.makeTerrain(3, 0, {mix, still:true}));
                return g.riskAt(c, 3, 0).stay;
            },
            name = shares => g.itemName({id:0, ...g.liquidOfShares(shares, 100)}),
            acid = harm({water:150000, acid_powder:150000}), vitriol = harm({vitriol:300000});
        return {
            twice:vitriol / acid, surface:g.surfaceAt(3, 0).id, film:(harm({vitriol:2000}), g.riskAt(c, 3, 0).heat),
            names:[{vitriol:1}, {vitriol:0.3, water:0.7}, {vitriol:0.02, water:0.98}].map(name), glow:!!hc.items.get('vitriol').glow
        };
    });
    expect(r.twice).toBeCloseTo(2, 1);
    expect(r.film).toBeGreaterThan(0.5);
    expect(r).toMatchObject({surface:'vitriol_pool', names:['vitriol', 'acid', 'acidic water'], glow:true});
});
