/*  Dolls and slots (see Dolls.js; Maynard, 12-15): item kinds expose slots and equip into
    slots; a creature's are its doll's parts', and those of what it has equipped. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/* global give, worn */

// Kinds to try things with, as the data would have them, with the data's own
const defineKinds = page => page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
    const wear = (name, equipsInto, more = {}) => ({name, category:'armor', subcategory:'light_armor', volume:10, equipsInto, ...more});
    hc.items.define({
        ...data.items,
        // (Clothing in the same slots as armor: Maynard, 12-16)
        cloth_shirt:wear('cloth shirt', ['chest.clothing', 'arm.clothing', 'arm.clothing']),
        back_plate:wear('back plate', ['back.armor']),
        tabard:wear('tabard', ['chest.clothing'], {slots:{brooch:1}}),
        brooch:wear('brooch', ['brooch']),
        belt:wear('belt', ['waist.belt'], {slots:{'hang.*':2}}),
        sash:wear('sash', ['hang.sash', 'chest.strap']),
        necklace:wear('necklace', ['neck.necklace']),
        cloak:wear('cloak', ['neck.clothing']),
        small_cap:wear('small cap', ['head.clothing'], {sizes:['tiny', 'small']}),
        big_cap:wear('big cap', ['head.clothing'], {sizes:['-small', '-tiny']}),
        bad_id:wear('bad id', ['chest-armor']),
        bad_slots:wear('bad slots', ['head.clothing'], {slots:{'a.b.c':1}}),
        bad_sizes:wear('bad sizes', ['head.clothing'], {sizes:['enormous']}),
        // (Somewhere to put what comes off, out of the way: Maynard, 12-15, see Equipment.stow)
        floating_bag:{name:'floating bag', category:'container', volume:10, equipsInto:['floating'], inventory:{}}
    });
    window.give = kind => {
        const g = hc.app.game, it = g.makeItem(kind);
        g.addItem(g.getPlayerCore(), it, true);
        return it;
    };
    // (What the core has equipped, and where, in words)
    window.worn = () => (g => g.equipment(g.getPlayerCore()).filter(it => it.kind !== 'floating_bag')
        .map(it => `${it.kind}: ${g.slotLabel(it)}`))(hc.app.game);
    const g = hc.app.game, c = g.getPlayerCore();
    c.inventory.items = [];
    g.addItem(c, g.makeItem('floating_bag'), true);
    g.equipAll(c);
    c.stats.str = 18;
    g.gameMap.rules.apPool = '100';
    c.ap = g.apMax(c);
    done();
})));

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('what an item equips into: an id, "a.b", or alternatives; a slot takes its own id, or "a.*" anything under a; sizes', async ({page}) => {
    const r = await page.evaluate(() => {
        const {expand, accepts, fitsSize} = hc.Slots;
        return {
            expand:['hold', 'chest.armor', '[chest|back|waist].[clothing|belt]', '[a|b]', 'chest-armor', 'a.b.c', 'a.*', ''].map(expand),
            accepts:[['chest.*', 'chest.armor'], ['chest.*', 'chest'], ['chest.*', 'back.armor'], ['chest', 'chest'],
                ['chest.clothing', 'chest.clothing'], ['chest.clothing', 'chest.armor'], ['arm', 'arm.armor']].map(a => accepts(...a)),
            sizes:[[null, 'huge'], [['small', 'medium'], 'small'], [['small', 'medium'], 'large'], [['-tiny'], 'small'], [['-tiny'], 'tiny']]
                .map(a => fitsSize(...a))
        };
    });
    expect(r).toEqual({
        expand:[['hold'], ['chest.armor'],
            ['chest.clothing', 'chest.belt', 'back.clothing', 'back.belt', 'waist.clothing', 'waist.belt'], ['a', 'b'], null, null, null, null],
        accepts:[true, false, false, true, true, false, false],
        sizes:[true, true, false, true, false]
    });
});

test('the data: the humanoid doll has no problems; a piece\'s slots are its parts\', the right hand before the left', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), slots = g.slotTable(c);
        return {
            problems:hc.Slots.dollProblems(), doll:g.templateOf(c).doll, size:g.sizeOf(c),
            holds:slots.filter(s => s.id === 'hold').map(s => s.ref),
            ids:[...new Set(slots.map(s => s.id))].sort(),
            // (No part's own slot is left: each has its part in it; its blood sac's, in its
            // own, Maynard, 12-15)
            parts:slots.filter(s => !s.id.includes('.') && !['hold', 'floating', 'body_fluid'].includes(s.id)).length,
            sac:[g.bloodSacOf(c)?.at, g.slotUse(c).get('doll|body_fluid|0') === g.bloodSacOf(c)],
            bad:['doll', 'chest', 'hand'].map(id => hc.items.get(id).innate)
        };
    });
    expect(r).toEqual({
        problems:[], doll:'humanoid', size:'medium',
        holds:['doll/chest/arm#0/hand|hold|0', 'doll/chest/arm#1/hand|hold|0'],
        // (Maynard, 12-16: clothing in the same slots as armor, no eyes; 12-15, no ears, nor shoulders)
        ids:['ankle.*', 'arm.*', 'back.*', 'back.pack', 'body_fluid', 'chest.*', 'chest.strap', 'face.*',
            'finger.*', 'floating', 'foot.*', 'hand.*', 'head.*', 'hold', 'leg.*', 'neck.*', 'neck.necklace', 'waist.*', 'wrist.*'],
        parts:0, sac:[['doll|body_fluid|0'], true], bad:[true, true, true]
    });
});

test('hands hold: a weapon in the right, a shield in the left; two hands take both; one weapon at a time', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            sword = give('long_sword'), shield = give('wooden_shield'), great = give('greatsword'), dagger = give('dagger');
        // (Not too bulky to put away, here: see the last test)
        for (const kind of ['wooden_shield', 'greatsword']) hc.items.get(kind).bulky = false;
        // (The shield first: it leaves the right hand for a weapon)
        g.playerEquip(c, shield.id);
        g.playerEquip(c, sword.id);
        out.push(worn(), sword.at);
        // (Another weapon: in place of the one held, not the shield)
        g.playerEquip(c, dagger.id);
        out.push(worn());
        // (Two hands: both come off; then the shield takes the two-handed weapon off)
        g.playerEquip(c, great.id);
        out.push(worn());
        g.playerEquip(c, shield.id);
        out.push(worn(), g.equippedIn(c, 'weapon') ?? null);
        return out;
    });
    expect(r).toEqual([
        ['long_sword: right hand', 'wooden_shield: left hand'], ['doll/chest/arm#0/hand|hold|0'],
        ['wooden_shield: left hand', 'dagger: right hand'],
        ['greatsword: both hands'],
        ['wooden_shield: left hand'], null
    ]);
});

test('clothing and armor share the body\'s slots (Maynard, 12-16): armor takes a shirt\'s place, the shirt put away; what comes off for something moves over where it can; a brooch on a tabard stays on it', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], ids = it => (it.at ?? []).map(ref => ref.split('|')[1]),
            chain = give('chain_shirt'), shirt = give('cloth_shirt'), tabard = give('tabard'), brooch = give('brooch'),
            quiver = give('quiver'), belt = give('belt'), plate = give('back_plate');
        out.push(g.equipProblem(c, brooch.id)); // (nowhere to pin it)
        // (A shirt, in the chest's and arms' slots; then a chain shirt in its place, the shirt
        // put away)
        g.playerEquip(c, shirt.id);
        out.push(ids(shirt));
        g.playerEquip(c, chain.id);
        out.push(worn().sort(), !!shirt.equipped);
        // (A tabard in the chain shirt's place, a brooch on it; unequipped, what's on it stays
        // on it: it's carried with it)
        g.playerEquip(c, tabard.id);
        g.playerEquip(c, brooch.id);
        out.push(worn().sort(), brooch.at[0].startsWith('item:' + tabard.id));
        g.playerEquip(c, tabard.id, true);
        out.push(g.attachedTo(tabard).map(it => it.kind));
        // (A quiver on the back, with no belt to hang it from; a belt on, then something
        // worn on the back: the quiver moves over to the belt)
        g.playerEquip(c, quiver.id);
        out.push(ids(quiver));
        g.playerEquip(c, belt.id);
        g.playerEquip(c, plate.id);
        out.push(ids(quiver), quiver.at[0].startsWith('item:' + belt.id), ids(plate));
        return out;
    });
    expect(r).toEqual([
        'slots',
        ['chest.*', 'arm.*', 'arm.*'],
        ['chain_shirt: chest, arms'], false,
        ['brooch: brooch', 'tabard: chest'], true,
        ['brooch'],
        ['back.*'],
        ['hang.*'], true, ['back.*']
    ]);
});

test('alternatives take the first slot free; what\'s on two things keeps either from coming off; a neck has a slot for a necklace and one for anything', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            quiver = give('quiver'), belt = give('belt'), sash = give('sash'), necklace = give('necklace'), cloak = give('cloak'),
            second = give('necklace');
        // (A quiver: on a belt if there's one, else the back)
        g.playerEquip(c, quiver.id);
        out.push(quiver.at.map(ref => ref.split('|').slice(1).join('|')));
        g.playerEquip(c, quiver.id, true);
        g.playerEquip(c, belt.id);
        g.playerEquip(c, quiver.id);
        out.push(quiver.at.map(ref => ref.split('|')[1]));
        // (A sash hanging from the belt and across the chest: the belt can't come off under it)
        g.playerEquip(c, sash.id);
        out.push(sash.at.map(ref => ref.split('|')[1]), g.equipProblem(c, belt.id, true));
        g.playerEquip(c, sash.id, true);
        out.push(g.equipProblem(c, belt.id, true));
        // (A necklace in its own slot, leaving the neck's other for a cloak; a second necklace
        // takes the first's place, the other slot being taken)
        g.playerEquip(c, necklace.id);
        g.playerEquip(c, cloak.id);
        out.push([necklace, cloak].map(it => it.at[0].split('|')[1]));
        g.playerEquip(c, second.id);
        out.push(!!necklace.equipped, !!cloak.equipped, !!second.equipped);
        return out;
    });
    expect(r).toEqual([['back.*|0'], ['hang.*'], ['hang.*', 'chest.strap'], 'covered', '', ['neck.necklace', 'neck.*'], false, true, true]);
});

test('sizes: what doesn\'t fit a creature\'s size can\'t be equipped, nor does an enemy put it on', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        // (As the data's is: the tests' goblin has no size; as it's parsed, and as the data has it)
        hc.species.get('goblin').size = hc.species.get('goblin').raw.size = 'small';
        const g = hc.app.game, c = g.getPlayerCore(), small = give('small_cap'), big = give('big_cap'),
            gob = g.addPiece('core', 'enemy', 3, 0, null, 'goblin');
        gob.inventory.items = [];
        for (const kind of ['big_cap', 'small_cap']) g.addItem(gob, g.makeItem(kind), true);
        g.equipAll(gob);
        return [g.sizeOf(c), g.equipProblem(c, small.id), g.equipProblem(c, big.id), g.sizeOf(gob), g.equipment(gob).map(it => it.kind),
            ['bad_id', 'bad_slots', 'bad_sizes'].map(id => !!hc.items.get(id))];
    });
    expect(r).toEqual(['medium', 'size', '', 'small', ['small_cap'], [false, false, false]]);
});

test('a lost part: what was equipped there comes off, and what needs it can\'t be equipped; without a doll, nothing can', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            sword = give('long_sword'), shield = give('wooden_shield'), great = give('greatsword'), chain = give('chain_shirt');
        g.playerEquip(c, shield.id);
        g.playerEquip(c, sword.id);
        g.playerEquip(c, chain.id);
        g.losePart(c, 'doll/chest/arm#1');
        out.push(worn(), g.equipProblem(c, great.id), g.equipProblem(c, chain.id), g.slotTable(c).filter(s => s.id === 'hold').length);
        // (Saved and loaded, as it was)
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const again = copy.getPlayerCore();
        out.push(copy.equipment(again).filter(it => it.kind !== 'floating_bag').map(it => it.at), again.dollMissing);
        // (A creeper without a doll: it equips nothing)
        hc.species.get('creeper').doll = 'none';
        const creeper = g.addPiece('core', 'enemy', 3, 0, null, 'creeper');
        g.addItem(creeper, g.makeItem('dagger'), true);
        g.equipAll(creeper);
        out.push(g.slotTable(creeper).length, g.equipment(creeper).length);
        return out;
    });
    expect(r).toEqual([
        ['long_sword: right hand'], 'slots', 'slots', 1,
        [['doll/chest/arm#0/hand|hold|0']], ['doll/chest/arm#1'],
        0, 0
    ]);
});

test('breeches come with four pockets, shown as one: each thing goes in the first pocket it fits, never across them; a belt\'s quiver stays on it (Maynard, 12-15)', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            breeches = give('breeches'), belt = give('leather_belt'), pouch = give('quiver');
        out.parts = breeches.inventory.items.map(it => [it.kind, it.at[0].split('|').slice(1).join('|'), !!hc.items.get(it.kind).innate]);
        for (const it of [breeches, belt, pouch]) g.playerEquip(c, it.id);
        out.worn = worn();
        // (The belt round the waist; the quiver on the belt, in it)
        out.held = [belt, pouch].map(it => g.findItem(c, it.id).holder.kind ?? 'piece');
        // (A dagger, two at most in a pocket, then a third; something too big for any pocket)
        const daggers = [1, 2, 3].map(() => give('dagger')), sword = give('long_sword');
        out.moved = daggers.map(d => [g.playerTransfer(c, d.id, breeches.id), g.findItem(c, d.id).holder.at?.[0].split('|')[2]]);
        out.big = g.transferProblem(c, sword.id, breeches.id);
        out.totals = g.holdingLimits(breeches);
        // (Off, the belt's quiver still on it; the breeches dropped, all that's in them goes)
        g.playerEquip(c, belt.id, true);
        g.playerEquip(c, breeches.id, true);
        out.off = [worn(), g.attachedTo(belt).map(it => it.kind)];
        g.gameMap.rules.dropCost = '0';
        g.playerDrop(c, breeches.id);
        out.ground = g.countOf(g.groundAt(c.x, c.y), 'dagger');
        return out;
    });
    expect(r).toEqual({
        parts:[0, 1, 2, 3].map(n => ['pocket', 'pocket|' + n, true]),
        worn:['breeches: legs', 'leather_belt: waist', 'quiver: belt'],
        held:['piece', 'leather_belt'],
        moved:[[true, '0'], [true, '0'], [true, '1']],
        big:'weight',
        totals:{totals:r.totals.totals, limits:{capacity:8, weight:8000, volume:800}},
        off:[[], ['quiver']],
        ground:3
    });
    expect(r.totals.totals.capacity).toBe(3);
});

test('a backpack on the back, over armor; a bandolier takes only flasks, and keeps them to hand: thrown straight from it', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            chain = give('chain_shirt'), pack = give('backpack'), band = give('bandolier'), flask = g.makeItem('glass_flask'),
            rock = give('rock');
        g.addItem(c, flask, true);
        for (const it of [chain, pack, band]) g.playerEquip(c, it.id);
        out.worn = worn();
        out.into = [g.transferProblem(c, rock.id, band.id), g.transferProblem(c, flask.id, band.id), g.playerTransfer(c, flask.id, band.id)];
        // (In the bandolier, it's to hand; in the backpack, not)
        out.quick = g.throwables(c).includes(flask);
        g.playerTransfer(c, flask.id, pack.id);
        out.packed = g.throwables(c).includes(flask);
        return out;
    });
    expect(r).toEqual({
        worn:['chain_shirt: chest, arms', 'backpack: back', 'bandolier: chest'],
        into:['kind', '', true], quick:true, packed:false
    });
});

test('sheaths (Maynard, 12-16): a small scabbard hangs from a belt, or goes on an ankle or the back, a dagger or short sword in it; a large one on a belt or the back, a long sword; a huge one only on the back (its slot, else the pack\'s), a greatsword; a holster a crossbow; a dagger is thrown from its scabbard', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            belt = give('leather_belt'), small = give('small_scabbard'), large = give('large_scabbard'),
            huge = give('huge_scabbard'), holster = give('crossbow_holster'), dagger = give('dagger');
        for (const it of [belt, small, large, huge, holster]) g.playerEquip(c, it.id);
        out.worn = worn();
        const into = (sheath, kind) => g.addProblem(sheath, g.makeItem(kind), 1);
        out.fits = {
            small:['dagger', 'short_sword', 'long_sword'].map(k => into(small, k)),
            large:['short_sword', 'long_sword', 'greatsword'].map(k => into(large, k)),
            huge:['long_sword', 'greatsword'].map(k => into(huge, k)),
            holster:['crossbow', 'short_bow'].map(k => into(holster, k))
        };
        // (One each)
        g.playerTransfer(c, dagger.id, small.id);
        out.full = into(small, 'dagger');
        out.quick = g.throwables(c).includes(dagger);
        // Without a belt: a small one on an ankle, a large one on the back; a huge one can't hang
        g.playerEquip(c, belt.id, true);
        const ankle = give('small_scabbard'), back = give('large_scabbard');
        for (const it of [ankle, back]) g.playerEquip(c, it.id);
        out.unbelted = [g.slotLabel(ankle), g.slotLabel(back)];
        out.hang = JSON.stringify(hc.items.get('huge_scabbard').equipsInto).includes('hang');
        return out;
    });
    expect(r).toEqual({
        worn:['leather_belt: waist', 'small_scabbard: belt', 'large_scabbard: belt', 'huge_scabbard: back', 'crossbow_holster: back'],
        fits:{small:['', '', 'kind'], large:['kind', '', 'kind'], huge:['kind', ''], holster:['', 'kind']},
        full:'capacity', quick:true, unbelted:['right ankle', 'back'], hang:false
    });
});

test('a sheath\'s equipFactor (Maynard, 12-16): drawing from it and putting back in it cost that much of the equip cost; put away, a weapon goes back in the sheath it was drawn from', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        g.keepsTurn = () => true;
        const belt = give('leather_belt'), pack = give('small_backpack');
        for (const it of [belt, pack]) g.playerEquip(c, it.id);
        const a = give('small_scabbard'), b = give('small_scabbard'), dagger = give('dagger'), sword = give('long_sword');
        for (const it of [a, b]) g.playerEquip(c, it.id);
        g.playerTransfer(c, dagger.id, b.id);
        const spent = act => {
            const ap = c.ap;
            act();
            return hc.formatAp(ap - c.ap);
        };
        out.costs = [hc.formatAp(g.equipCostOf(c, dagger, null)), hc.formatAp(g.equipCostOf(c, dagger)),
            hc.formatAp(Math.round(g.equipCostOf(c, dagger, null) * 0.4))];
        // Drawn from the second scabbard, and put back in it, not the first (the same, and empty)
        out.draw = spent(() => g.playerEquip(c, dagger.id));
        out.drawn = [g.slotLabel(dagger), dagger.sheath === b.id];
        out.put = spent(() => g.playerEquip(c, dagger.id, true));
        out.back = [g.findItem(c, dagger.id).holder.id === b.id, a.inventory.items.length];
        // Coming off for something else, it goes back in it too
        g.playerEquip(c, dagger.id);
        g.playerEquip(c, sword.id);
        out.off = g.findItem(c, dagger.id).holder.id === b.id;
        // A long sword, with no scabbard, at its full cost, into the pack
        const full = hc.formatAp(g.equipCostOf(c, sword, null));
        out.sword = [spent(() => g.playerEquip(c, sword.id, true)) === full, g.findItem(c, sword.id).holder.id === pack.id];
        return out;
    });
    expect(r.costs[1]).toBe(r.costs[2]);
    expect(r).toEqual({
        costs:[r.costs[0], r.costs[2], r.costs[2]], draw:r.costs[2], drawn:['right hand', true], put:r.costs[2],
        back:[true, 0], off:true, sword:[true, true]
    });
});

test('jewelry (Maynard, 12-16): a ring on each hand\'s ring slot, a third in place of the first; a brooch on a robe; neither wears', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            rings = [give('gold_ring'), give('silver_ring'), give('silver_ring')], brooch = give('brooch');
        const out = {noRobe:g.equipProblem(c, brooch.id)};
        g.playerEquip(c, give('robe').id);
        out.rings = rings.map(it => g.equipProblem(c, it.id) || (g.playerEquip(c, it.id), g.slotLabel(it)));
        out.first = !!rings[0].equipped;
        out.brooch = [g.playerEquip(c, brooch.id), g.slotLabel(brooch)];
        out.durability = [rings[0].durability ?? null, brooch.durability ?? null];
        return out;
    });
    expect(r).toEqual({
        noRobe:'slots', rings:['right finger', 'left finger', 'right finger'], first:false, brooch:[true, 'brooch'],
        durability:[null, null]
    });
});

test('a corpse picked up: what it wears isn\'t on who carries it, nor in the way of what they\'d wear', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'player', c.x + 1, c.y), out = {};
        Object.assign(g.gameMap.rules, {carryWeight:'1000000', carryVolume:'1000000'});
        c.ap = 1000;
        e.inventory.items = [];
        for (const kind of ['leather_armor', 'long_sword', 'breeches']) g.addItem(e, g.makeItem(kind), true);
        g.equipAll(e);
        const has = g.equipment(e).map(it => it.kind);
        g.removePiece(e);
        g.leaveRemains(e);
        const corpse = g.groundAt(e.x, e.y).inventory.items.find(it => it.remainsOf);
        out.wears = has.length > 1 && corpse.inventory.items.filter(it => it.at).length === has.length;
        c.inventory.items = [];
        out.took = [g.takeProblem(c, corpse.id), g.playerTake(c, corpse.id), g.wornItems(c).map(it => it.kind), g.freeHands(c).length];
        const sword = g.makeItem('long_sword');
        g.addItem(c, sword, true);
        g.equipAll(c);
        out.held = [g.equippedIn(c, 'weapon') === sword, g.slotUse(c).get(sword.at[0]) === sword];
        return out;
    })).toEqual({wears:true, took:['', true, ['corpse'], 1], held:[true, true]});
});

test('what\'s in a sack held in the hand it goes in is taken out before the sack\'s dropped: one of it, not two', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), all = holder => (holder?.inventory?.items ?? []).flatMap(it => [it, ...all(it)]),
            [sack, sword, shield] = ['small_sack', 'short_sword', 'wooden_shield'].map(kind => g.makeItem(kind)),
            count = holder => all(holder).filter(it => it.id === sword.id).length;
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        c.inventory.items = [];
        g.addItem(sack, sword, true);
        for (const it of [shield, sack]) {
            g.addItem(c, it, true);
            g.playerEquip(c, it.id);
        }
        // (The other hand has the shield, and it has nowhere to put the sack: on the ground)
        const did = g.playerEquipAt(c, sword.id, sack.at[0]);
        return [did, !!sword.equipped, count(c), count(g.groundAt(c.x, c.y)), g.groundAt(c.x, c.y)?.inventory.items.map(it => it.id === sack.id)];
    });
    expect(r).toEqual([true, true, 1, 0, [true]]);
});

test('what\'s bulky (Maynard, 12-29) goes in no pack: in a hand, its scabbard or holster, or a carrying strap, one each, worn on the back or the chest, in any of their slots, or a pack\'s', async ({page}) => {
    await defineKinds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            into = (holder, kind) => g.addProblem(holder, g.makeItem(kind), 1);
        c.inventory.items = [];
        out.kinds = hc.items.list().filter(k => k.bulky).map(k => k.id).sort();
        out.twoHanded = hc.items.list().filter(k => k.hands === 2 && !k.bulky).map(k => k.id);
        const pack = give('backpack'), straps = [1, 2, 3].map(() => give('carrying_strap'));
        g.playerEquip(c, pack.id);
        out.fits = [pack, 'large_sack', 'belt_pouch', 'huge_scabbard', 'crossbow_holster', straps[0], 'corpse'].map(h =>
            ['spear', 'greatsword', 'crossbow', 'long_sword'].map(k => into(typeof h === 'string' ? g.makeItem(h) : h, k)));
        // On the pack (Maynard, 1-2); beside it, on the back; then the chest's
        for (const s of straps) c.ap = g.apMax(c), g.playerEquip(c, s.id);
        out.worn = straps.map(s => s.at?.map(ref => hc.Slots.parse(ref).id) ?? null);
        out.pack = !!pack.equipped;
        // Taken, it hangs on one, not in the pack nor a hand
        const spear = g.makeItem('spear');
        g.addItem(g.groundAt(c.x, c.y, true), spear, true);
        c.ap = g.apMax(c);
        out.took = [g.playerTake(c, spear.id), g.findItem(c, spear.id).holder.kind];
        // Two of them change places, on the strap and in the hands, none dropped
        const pike = g.makeItem('pike');
        g.addItem(straps[2], pike, true);
        g.playerEquip(c, spear.id);
        for (const s of straps.slice(0, 2)) if (!s.inventory?.items.length) g.takeOut(g.findItem(c, s.id).holder, s);
        c.ap = g.apMax(c);
        out.room = [g.stowCount(c, spear, {hands:false}), g.stowCount(c, spear, {hands:false, leaving:pike})];
        out.swap = [g.playerEquip(c, pike.id), g.inHand(pike), g.findItem(c, spear.id)?.holder.kind ?? null];
        // With no strap, a hand; with neither, nowhere, and why
        c.inventory.items = [pack];
        const [a, b, d] = ['spear', 'pike', 'wooden_shield'].map(kind => {
            const it = g.makeItem(kind);
            g.addItem(g.groundAt(c.x, c.y, true), it, true);
            return it;
        });
        for (const it of [a, b]) c.ap = g.apMax(c), g.playerTake(c, it.id);
        out.held = [a, b].map(it => !!it.held);
        out.no = [g.takeProblem(c, d.id), g.transferProblem(c, d.id, pack.id)];
        return out;
    });
    expect(r).toEqual({
        kinds:['crossbow', 'great_club', 'greatsword', 'ladder', 'pickaxe', 'pike', 'quarterstaff', 'short_bow', 'shovel', 'sledgehammer', 'spear', 'ten_foot_pole', 'wooden_shield'],
        twoHanded:[],
        fits:[['bulky', 'bulky', 'bulky', ''], ['bulky', 'bulky', 'bulky', ''], ['bulky', 'bulky', 'bulky', ''], ['kind', '', 'kind', 'kind'],
            ['kind', 'kind', '', 'kind'], ['', '', '', 'kind'], ['', '', '', '']],
        worn:[['back.strap'], ['back.*'], ['chest.strap']], pack:true, took:[true, 'carrying_strap'], room:[0, 1], swap:[true, true, 'carrying_strap'], held:[true, true], no:['bulky', 'bulky']
    });
});
