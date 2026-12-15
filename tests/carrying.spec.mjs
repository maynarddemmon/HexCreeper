/*  Carrying (see Equipment.js; Maynard, 12-15): a piece has no room of its own. What it has
    it wears or holds, or carries in what it wears or holds; anything can be held, in a
    free hand, to carry it. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/* global give, where */

// The core carrying nothing, strong, with points to spare; give(kind, count) gives it
// something as it is (see Items.addItem, force), where(it) says where something is.
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory.items = [];
        c.stats.str = c.stats.con = 18;
        Object.assign(g.gameMap.rules, {apPool:'100', takeCost:'0', dropCost:'0', transferCost:'0'});
        c.ap = g.apMax(c);
        window.give = (kind, count = 1) => {
            const it = g.makeItem(kind, count);
            g.addItem(c, it, true);
            return it;
        };
        // (What holds it, and if it's on the core, where: "quiver", "pocket", "left hand")
        window.where = it => {
            const found = g.findItem(c, it.id);
            return !found ? null : it.at ? g.slotLabel(it) : found.holder === c ? 'as it is' : found.holder.kind;
        };
    });
};

test('what a piece takes goes where it carries things: what keeps it to hand first, then the least roomy, then a free hand; else no room', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        for (const kind of ['breeches', 'small_backpack', 'bandolier', 'quiver']) give(kind);
        g.equipAll(c);
        out.worn = g.equipment(c).map(it => it.kind);
        // (Each from the ground, taken: coins in a pocket, a flask in the bandolier, arrows in
        // the quiver, a sword in the pack; another sword, and a helm, in hand; then none)
        const taken = [], take = (kind, count = 1) => {
            const it = g.makeItem(kind, count);
            g.addItem(g.groundAt(c.x, c.y, true), it, true);
            taken.push(it);
            return [g.takeProblem(c, it.id), g.playerTake(c, it.id), where(it)];
        };
        out.took = [take('gold_coin', 20), take('flask'), take('arrow', 10), take('long_sword'), take('long_sword'),
            take('iron_helm')];
        out.full = [g.fitCount(c, g.makeItem('long_sword')), g.addProblem(c, g.makeItem('long_sword'))];
        // (More of what it holds goes onto the stack held)
        const darts = take('dart', 5), more = take('dart', 3);
        out.darts = [darts, more, g.countOf(c, 'dart'), c.inventory.items.filter(it => it.kind === 'dart').length];
        // (Taking what it carries already: it's there)
        out.there = g.takeProblem(c, taken.find(it => it.kind === 'iron_helm').id);
        return out;
    });
    expect(r).toEqual({
        worn:['breeches', 'small_backpack', 'bandolier', 'quiver'],
        took:[['', true, 'pocket'], ['', true, 'bandolier'], ['', true, 'quiver'], ['', true, 'small_backpack'],
            ['', true, 'small_backpack'], ['', true, 'small_backpack']],
        full:[r.full[0], ''],
        darts:r.darts, there:'there'
    });
    expect(r.full[0]).toBeGreaterThan(0);
});

test('with nowhere to carry things, a piece holds them, a stack in each hand; then there\'s no room', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            take = (kind, count = 1) => {
                const it = g.makeItem(kind, count);
                g.addItem(g.groundAt(c.x, c.y, true), it, true);
                return [g.playerTake(c, it.id), where(it)];
            };
        out.push(take('rag', 3), take('iron_helm'), take('dagger'));
        out.push(g.takeProblem(c, g.groundAt(c.x, c.y).inventory.items[0].id));
        // (The helm held is no armor: only what's worn counts; equipped, it's on the head, and
        // the hand is free)
        const helm = c.inventory.items.find(it => it.kind === 'iron_helm'), armor = g.armorOf(c);
        out.push(g.equipment(c).length, g.equipProblem(c, helm.id), g.playerEquip(c, helm.id), where(helm),
            g.armorOf(c) !== armor, g.freeHands(c).length);
        return out;
    });
    expect(r).toEqual([
        [true, 'left hand'], [true, 'right hand'], [false, null], 'capacity',
        0, '', true, 'head', true, 1
    ]);
});

test('Hold and Put away: anything can be held; unequipping puts it away, or a hand if it wasn\'t in one; nowhere, it can\'t be', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            pack = give('small_backpack'), rag = give('rag'), helm = give('iron_helm'), sword = give('long_sword');
        g.playerEquip(c, pack.id);
        // (Into the pack, as given things go)
        g.settleCarried(c);
        out.packed = [rag, helm, sword].map(where);
        // Hold: in a free hand, from the pack; Put away: back in it
        out.hold = [g.equipProblem(c, rag.id), g.playerEquip(c, rag.id), where(rag), g.isOn(rag), g.equipProblem(c, rag.id)];
        out.stow = [g.equipProblem(c, rag.id, true), g.playerEquip(c, rag.id, true), where(rag)];
        // A sword wielded from the pack; unequipped, put back in it
        out.wield = [g.playerEquip(c, sword.id), where(sword), g.equippedIn(c, 'weapon') === sword];
        out.unwield = [g.playerEquip(c, sword.id, true), where(sword)];
        // The helm worn, the rag held; with the pack full, unequipped, it's held (it wasn't in
        // a hand)
        g.playerEquip(c, helm.id);
        g.playerEquip(c, rag.id);
        while (g.fitCount(pack, g.makeItem('dagger'))) g.addItem(pack, g.makeItem('dagger'), true);
        out.full = [g.equipProblem(c, helm.id, true), g.playerEquip(c, helm.id, true), where(helm)];
        // Held, it isn't on (it can be worn again, or dropped); the sword can be wielded: the
        // hands are full, and there's nowhere to put what's in them, so that's dropped
        // (Maynard, 12-15)
        out.nowhere = [g.equipProblem(c, helm.id, true), g.equipProblem(c, helm.id), g.equipProblem(c, sword.id),
            g.dropProblem(c, helm.id)];
        // The rag, the pack full: nowhere to put it away (not back in a hand)
        out.rag = [where(rag), g.equipProblem(c, rag.id, true)];
        return out;
    });
    expect(r).toEqual({
        packed:['small_backpack', 'small_backpack', 'small_backpack'],
        hold:['', true, 'left hand', true, 'equipped'],
        stow:['', true, 'small_backpack'],
        wield:[true, 'right hand', true],
        unwield:[true, 'small_backpack'],
        full:['', true, 'right hand'],
        nowhere:['unequipped', '', '', ''],
        rag:['left hand', 'room']
    });
});

test('what comes off for something else goes in a hand it doesn\'t take, or with nowhere to go, drops; dropping some of a stack held leaves the rest held', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], ground = () => g.countOf(g.groundAt(c.x, c.y), 'gold_coin'),
            sword = give('long_sword'), coins = give('gold_coin', 10), shield = give('wooden_shield');
        g.playerEquip(c, sword.id);
        g.playerEquip(c, coins.id);
        out.push(where(sword), where(coins));
        // (The shield takes the left hand: the coins have nowhere else to go, the right
        // being the sword's, so they drop: Maynard, 12-15)
        out.push(g.equipProblem(c, shield.id), g.playerEquip(c, shield.id), where(shield), where(coins), ground());
        // (Taken back, without the sword: in the free hand; four dropped, six still held)
        g.playerDrop(c, sword.id);
        g.playerTake(c, coins.id);
        g.playerDrop(c, coins.id, 4);
        out.push(coins.count, where(coins), ground());
        return out;
    });
    expect(r).toEqual(['right hand', 'left hand', '', true, 'left hand', null, 10, 6, 'right hand', 4]);
});

test('a corpse lets go of what its piece only held; what it wore stays worn', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            e = g.addPiece('core', 'enemy', 2, 0, null, 'creeper');
        hc.species.get('creeper').doll = 'humanoid';
        e.inventory = {items:[]};
        const helm = g.makeItem('iron_helm'), rag = g.makeItem('rag');
        g.addItem(e, helm, true);
        g.equipAll(e);
        g.stow(e, rag);
        const before = [!!helm.equipped, !!rag.held];
        g.damage(e, 100, c);
        delete hc.species.get('creeper').doll;
        return [before, !!helm.equipped, !!rag.equipped, !!rag.held];
    });
    expect(r).toEqual([[true, true], true, false, false]);
});

test('a container\'s volume: its own, and what\'s in it times its volumeFactor (a pack\'s a quarter, a flask\'s none)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        for (const kind of ['backpack', 'small_sack', 'flask', 'water_skin']) {
            const it = g.makeItem(kind), empty = g.itemVolume(it), factor = hc.items.get(kind).inventory.volumeFactor;
            const thing = kind === 'flask' || kind === 'water_skin' ? g.makeItem('water', 250) : g.makeItem('long_sword');
            g.addItem(it, thing, true);
            out[kind] = [empty === hc.items.get(kind).volume, factor, g.itemVolume(it) - empty === factor * g.itemVolume(thing)];
        }
        return out;
    });
    expect(r).toEqual({
        backpack:[true, 0.25, true], small_sack:[true, 0.5, true], flask:[true, 0, true], water_skin:[true, 1, true]
    });
});

test('the data: every playable background starts with its clothes and a pack worn, nothing carried as it is; enemies too', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, loose = p => (p.inventory?.items ?? []).filter(it => !it.at).map(it => it.kind),
            out = {characters:{}, enemies:{}};
        for (const b of hc.backgrounds.list().filter(b => b.playable)) {
            const p = g.characterPiece({species:'human', backgrounds:[b.id]});
            out.characters[b.id] = [g.equipment(p).filter(it => ['breeches', 'robe', 'small_backpack'].includes(it.kind))
                .map(it => it.kind === 'robe' ? 'breeches' : it.kind).sort(), loose(p)];
        }
        for (const e of hc.enemies.list().filter(e => e.id !== 'creeper')) {
            const p = g.addPiece('core', 'enemy', 20, 20, null, e.id);
            out.enemies[e.id] = loose(p);
            g.removePiece(p);
        }
        return out;
    });
    for (const [id, got] of Object.entries(r.characters)) expect([id, got]).toEqual([id, [['breeches', 'small_backpack'], []]]);
    for (const [id, got] of Object.entries(r.enemies)) expect([id, got]).toEqual([id, []]);
    // (A robe for those who'd wear one)
    const {backgrounds} = readData('entities.json5', {real:true});
    expect(['acolyte', 'scholar', 'hermit'].map(id => backgrounds[id].items[0])).toEqual(['robe', 'robe', 'robe']);
});

test('a species\' slots and a trait\'s slotsAdj are gone: errors', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        hc.traits.define({...data.traits, packrat:{name:'Packrat', description:'', slotsAdj:1}, ok:{name:'Ok', description:''}});
        hc.species.define({...data.species, mule:{name:'Mule', slots:20}});
        done([!!hc.traits.get('packrat'), !!hc.traits.get('ok'), !!hc.species.get('mule')]);
    })));
    expect(r).toEqual([false, true, false]);
});
