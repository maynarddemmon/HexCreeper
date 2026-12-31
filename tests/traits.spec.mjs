/*  Traits (see Traits.js; Maynard, 12-14): what a creature is like, apart from its
    species, named by its species, backgrounds, profile and itself; each had once, their
    values added (immunities combined as chances), ranges rolled once for each creature. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, sheetTab, T} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
});

// Some traits to try things with, as the data would have them (in place of the data's
// own, but for mold_eater and carrion_eater)
const TRY = {
    fire_born:{name:'Fire Born', description:'Born of fire.', resistance:{fire:[3, 5]}},
    tough:{name:'Tough', description:'Hard to hurt.', resistance:{fire:1, PHYSICAL:1}, armor:{PHYSICAL:2}},
    warded:{name:'Warded', description:'Half the cold passes it by.', immunities:{cold:50}},
    frost_born:{name:'Frost Born', description:'Born of ice.', immunities:{cold:90}},
    strong:{name:'Strong', description:'Strong.', statsAdj:{str:[0, 2, 1], agl:-1}, heightAdj:[0.1, 0.3]},
    giant:{name:'Giant', description:'Huge.', height:[3, 4], stats:{str:[10, 15, 25]}}
};

test('the data: mold and rotten food don\'t hurt goblins, ogres and their like, by their traits; a hobgoblin has a goblin\'s', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, gob = g.addPiece('core', 'enemy', 3, 0, null, 'goblin'), c = g.getPlayerCore(),
            // (Of these two: the data gives them more)
            ids = id => g.speciesTraits(id).map(t => t.id).filter(t => t === 'mold_eater' || t === 'carrion_eater');
        return {
            species:['goblin', 'hobgoblin', 'orc', 'half_orc', 'ogre', 'human'].map(ids),
            piece:[g.traitIds(gob).filter(id => !hc.backgrounds.get(id)), g.hasTrait(gob, 'mold_eater'), g.hasTrait(c, 'mold_eater')],
            resistance:[gob, c].map(p => ['poison.mold', 'poison.rotten'].map(t => g.resistanceFor(p, t))),
            // (Not its background, a trait of its own type)
            named:g.traitsOf(gob).filter(t => !t.type).map(t => [t.name, !!t.description])
        };
    });
    expect(r).toEqual({
        species:[['mold_eater', 'carrion_eater'], ['mold_eater', 'carrion_eater'], ['mold_eater'], ['mold_eater'],
            ['mold_eater', 'carrion_eater'], []],
        piece:[['mold_eater', 'carrion_eater'], true, false],
        resistance:[[1, 2], [0, 0]],
        named:[['Mold Eater', true], ['Carrion Eater', true]]
    });
});

test('a creature has its species\', backgrounds\', profile\'s and own traits, each once; "-id" takes one away, "--id" two', async ({page}) => {
    const r = await page.evaluate(TRY => {
        const g = hc.app.game, c = g.getPlayerCore(),
            human = hc.species.get('human'), urchin = hc.backgrounds.get(c.backgrounds[0].id),
            // (Not its backgrounds, traits too: see the test after)
            traitIds = p => g.traitIds(p).filter(id => !hc.backgrounds.get(id));
        hc.traits.define({...TRY, mold_eater:{name:'Mold Eater', resistance:{'poison.mold':1}}});
        const out = [];
        // (Named twice, had once)
        human.traits = ['tough', 'warded'];
        urchin.traits = ['tough', '-warded'];
        out.push(traitIds(c));
        c.traits = ['warded', 'fire_born'];
        out.push(traitIds(c));
        // (Two taken away: the species' and the background's)
        c.traits = ['--tough'];
        out.push(traitIds(c));
        // (Never below none: taken away, then given, it has it)
        human.traits = [];
        urchin.traits = ['-strong'];
        c.traits = ['strong'];
        out.push(traitIds(c));
        // (An enemy's profile's, after its species')
        hc.enemies.get('goblin').traits = ['-carrion_eater', 'tough'];
        out.push(traitIds(g.addPiece('core', 'enemy', 3, 0, null, 'goblin')));
        return out;
    }, TRY);
    expect(r).toEqual([
        ['tough'], ['tough', 'warded', 'fire_born'], [], ['strong'], ['mold_eater', 'tough']
    ]);
});

test('what comes of a creature\'s traits is worked out once, and again when they change, or what gives them, or the data', async ({page}) => {
    const r = await page.evaluate(TRY => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        hc.traits.define(TRY);
        out.once = [g.traitIds(c) === g.traitIds(c), g.templateOf(c) === g.templateOf(c), Object.isFrozen(g.traitIds(c))];
        const has = id => [g.hasTrait(c, id), g.traitIds(c).includes(id)], was = has('tough');
        g.gainTrait(c, 'tough');
        out.gained = [was, has('tough')];
        // (A copy of it, elsewhere say, and one of another species)
        out.copy = [g.traitIds({...c}).join() === g.traitIds(c).join(), g.templateOf({...c, species:'ogre'}).id];
        c.species = 'goblin';
        out.species = [g.templateOf(c).id, g.heightOf(c) < 1.5];
        // (The trait's gone from the data; back, it has it again)
        const {tough, ...rest} = TRY;
        hc.traits.define(rest);
        out.data = [has('tough')];
        hc.traits.define({...rest, tough});
        out.data.push(has('tough'));
        g.loseTrait(c, 'tough');
        out.lost = has('tough');
        return out;
    }, TRY);
    expect(r).toEqual({
        once:[true, true, true], gained:[[false, false], [true, true]], copy:[true, 'ogre'], species:['goblin', true],
        data:[[false, false], [true, true]], lost:[false, false]
    });
});

test('traits add: resistance, armor; immunities combine as chances; a range is rolled once for each', async ({page}) => {
    const r = await page.evaluate(TRY => {
        const g = hc.app.game, c = g.getPlayerCore(), before = {armor:g.armorFor(c, 'slashing')};
        hc.traits.define(TRY);
        g.gainTrait(c, 'fire_born');
        g.gainTrait(c, 'tough');
        g.gainTrait(c, 'strong');
        const fire = g.resistanceFor(c, 'fire'), rolled = structuredClone(c.traitRolls);
        g.gainTrait(c, 'warded');
        const half = g.immunityFor(c, 'cold');
        g.gainTrait(c, 'frost_born');
        // (Another piece rolls its own; one that loses a trait and gains it again has it as it was)
        const kid = g.addPiece('core', 'player', 1, 0, c.id);
        kid.traits = ['fire_born'];
        g.loseTrait(c, 'fire_born');
        const lost = g.resistanceFor(c, 'fire');
        g.gainTrait(c, 'fire_born');
        // (Saved and loaded, the same)
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const again = copy.getPlayerCore();
        return {
            fire, rolled, lost, half, immunity:g.immunityFor(c, 'cold'), resistance:g.resistanceFor(c, 'slashing'),
            armor:g.armorFor(c, 'slashing') - before.armor,
            kid:g.resistanceFor(kid, 'fire'), back:g.resistanceFor(c, 'fire'),
            loaded:[copy.traitIds(again).filter(id => !hc.backgrounds.get(id)), copy.resistanceFor(again, 'fire'), copy.immunityFor(again, 'cold')]
        };
    }, TRY);
    const fire = r.rolled.fire_born.resistance.fire;
    expect(fire).toBeGreaterThanOrEqual(3);
    expect(fire).toBeLessThanOrEqual(5);
    expect(r.kid).toBeGreaterThanOrEqual(3);
    expect(r.kid).toBeLessThanOrEqual(5);
    expect(r).toEqual({
        ...r, fire:fire + 1, lost:1, half:50, immunity:95, resistance:1, armor:2, back:fire + 1,
        // (Taken away and given again, it comes last)
        loaded:[['tough', 'strong', 'warded', 'frost_born', 'fire_born'], fire + 1, 95]
    });
});

test('traits give bases for height and stats, under a species\' own; and adjust them, as a species can (Maynard, 12-14)', async ({page}) => {
    // (The data's species, not the tests')
    const real = readData('entities.json5', {real:true}).species;
    const r = await page.evaluate(real => new Promise(done => hc.maps.loadIndex(data => {
        hc.species.define({...data.species, ...real});
        done(Object.fromEntries(['human', 'dwarf', 'mountain_dwarf', 'elf', 'wood_elf'].map(id => {
            const s = hc.species.get(id);
            return [id, {height:s.heightRange, str:[s.ranges.str[0], s.base.str, s.ranges.str[1]],
                agl:[s.ranges.agl[0], s.base.agl, s.ranges.agl[1]], con:s.base.con}];
        })));
    })), real);
    expect(real.human.traits).toEqual(['creature_medium','creature_intelligent']);
    expect(r).toEqual({
        // (A medium creature's)
        human:{height:[1.5, 2], str:[3, 10, 18], agl:[3, 10, 18], con:10},
        // (Stout: str 1 more, agl 1 less, at the base and the top (Maynard, 12-18: the
        // top moves too); 0.4–0.5 m shorter; its own con)
        dwarf:{height:[1.1, 1.5], str:[3, 11, 19], agl:[3, 9, 17], con:11},
        // (Extra stout, not stout: 2 each way; its own con)
        mountain_dwarf:{height:[1.1, 1.5], str:[3, 12, 20], agl:[3, 8, 16], con:12},
        // (Sleight; its own con; 0.1 m shorter)
        elf:{height:[1.4, 1.9], str:[3, 9, 17], agl:[3, 11, 19], con:9},
        // (Its own agl adjustment, 2 more, on an elf's)
        wood_elf:{height:[1.4, 1.9], str:[3, 9, 17], agl:[3, 13, 21], con:9}
    });
});

test('a creature\'s own traits, its backgrounds\' and its profile\'s give bases over its species\', and adjust them', async ({page}) => {
    const r = await page.evaluate(TRY => {
        const g = hc.app.game, c = g.getPlayerCore(),
            look = p => ({height:g.standingHeightOf(p), str:g.statRange(p, 'str'), agl:g.statRange(p, 'agl')}),
            before = look(c);
        hc.traits.define(TRY);
        // (Your core: a human 1.7 m tall; its stats as they go, from its base ones)
        const str = [c.stats.str], agl = [c.stats.agl];
        g.gainTrait(c, 'strong');
        const strong = look(c);
        str.push(c.stats.str);
        agl.push(c.stats.agl);
        g.gainTrait(c, 'giant');
        const giant = look(c);
        str.push(c.stats.str);
        g.loseTrait(c, 'strong');
        str.push(c.stats.str);
        agl.push(c.stats.agl);
        g.loseTrait(c, 'giant');
        str.push(c.stats.str);
        g.gainTrait(c, 'strong');
        g.gainTrait(c, 'giant');
        // (A background's: a creature of it starts from its base stats)
        hc.backgrounds.get(c.backgrounds[0].id).traits = ['giant'];
        const baseline = g.baselineStats('human', [c.backgrounds[0].id]).str;
        // (An enemy profile's, the tallest it could be)
        hc.enemies.get('goblin').traits = ['giant'];
        return {before, strong, giant, baseline, tallest:g.enemyHeight('goblin'), str, agl};
    }, TRY);
    const [str] = r.str, [agl] = r.agl;
    // (Strong: 2 more str, 1 less agl; a giant: str from 15, not 10, so 5 more; strong
    // lost, 2 less; the giant lost, back where it was)
    expect(r.str).toEqual([str, str + 2, str + 7, str + 5, str]);
    expect(r.agl).toEqual([agl, agl - 1, agl]);
    expect(r).toEqual({...r,
        before:{height:1.7, str:[3, 18], agl:[3, 18]},
        strong:{height:r.strong.height, str:[3, 19], agl:[2, 17]},
        giant:{height:r.giant.height, str:[10, 26], agl:[2, 17]},
        baseline:15, tallest:4
    });
    expect(r.strong.height).toBeGreaterThanOrEqual(1.8);
    expect(r.strong.height).toBeLessThanOrEqual(2.0);
    expect(r.giant.height).toBeGreaterThanOrEqual(3.1);
    expect(r.giant.height).toBeLessThanOrEqual(4.3);
});

test('a sub-species has its parent\'s traits, less those it takes away', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        hc.species.define({...data.species, runt:{extends:'goblin', name:'Runt', traits:['-carrion_eater']}});
        done([hc.species.get('runt').traits, hc.app.game.speciesTraits('runt').map(t => t.id)]);
    })));
    expect(r).toEqual([['mold_eater', 'carrion_eater', '-carrion_eater'], ['mold_eater']]);
});

test('a species\' height can be a range, each creature\'s rolled in it, to the cm (Maynard, 12-14)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, hob = hc.species.get('hobgoblin'),
            heights = Array.from({length:20}, (_, i) => g.standingHeightOf(g.addPiece('core', 'enemy', 3 + i, 0, null, 'hobgoblin')));
        return {range:hob.heightRange, typical:hob.height, heights, tallest:g.enemyHeight('hobgoblin')};
    });
    expect(r.range).toEqual([1.5, 1.8]);
    expect(r.typical).toBeCloseTo(1.65, 6);
    expect(r.heights.every(h => h >= 1.5 && h <= 1.8 && Math.abs(h * 100 - Math.round(h * 100)) < 1e-6)).toBe(true);
    expect(new Set(r.heights).size).toBeGreaterThan(1);
    expect(r.tallest).toBe(1.8);
});

test('the character sheet lists its traits, what each is in a tooltip; an enemy pointed at names its own', async ({page}) => {
    const desc = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gainTrait(c, 'mold_eater');
        g.selectedId = c.id;
        return hc.traits.get('mold_eater').description;
    });
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    const line = page.locator('.myt-SheetRow').filter({has:page.getByText(T('sheet-traits'), {exact:true})});
    await expect(line).toContainText('Mold Eater');
    await expect(line.getByText('Mold Eater', {exact:true})).toHaveAttribute('title', T('sheet-trait-tip', 'Mold Eater', desc));
    await page.keyboard.press('Escape');
    // (A goblin pointed at: its traits, by name)
    const status = await page.evaluate(() => {
        hc.app.game.addPiece('core', 'enemy', 2, 0, null, 'goblin');
        hc.view.hover = {x:2, y:0};
        return hc.statusText.statusText('');
    });
    expect(status).toContain(T('status-traits', 'Mold Eater, Carrion Eater'));
});

test('a background is a trait (Maynard, 12-14): had, looked up and counted as any other, of its own type', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), urchin = c.backgrounds[0].id;
        return {
            id:urchin, has:g.hasTrait(c, urchin), type:g.traitsOf(c).find(t => t.id === urchin)?.type,
            byId:hc.traitById(urchin) === hc.backgrounds.get(urchin),
            // (Taken away as its own, it's gone)
            gone:(c.traits = ['-' + urchin], g.hasTrait(c, urchin))
        };
    });
    expect(r).toEqual({id:r.id, has:true, type:'background', byId:true, gone:false});
});

test('a trait can give others, taken away with it; one that gives itself, by way of others, is an error; a trait\'s id can\'t be a background\'s', async ({page}) => {
    const errors = [];
    page.on('console', m => {if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), urchin = c.backgrounds[0].id;
        hc.traits.define({
            mold_eater:{name:'Mold Eater', resistance:{'poison.mold':1}},
            tough:{name:'Tough', armor:{PHYSICAL:1}},
            orcish:{name:'Orcish', traits:['mold_eater', 'tough']},
            half:{name:'Half', traits:['orcish', '-tough']},
            a:{name:'A', traits:['b']}, b:{name:'B', traits:['a']}, after:{name:'After', traits:['a']},
            [urchin]:{name:'Not a background'}
        });
        hc.checkTraitLoops();
        const ids = list => (c.traits = list, g.traitIds(c).filter(id => id !== urchin));
        return {
            orcish:ids(['orcish']), half:ids(['half']), away:ids(['orcish', '-orcish']), kept:ids(['tough', 'orcish', '-orcish']),
            armor:(c.traits = ['orcish'], g.armorFor(c, 'slashing')),
            left:['a', 'b', 'after'].map(id => !!hc.traits.get(id))
        };
    });
    expect(r).toEqual({
        orcish:['orcish', 'mold_eater', 'tough'], half:['half', 'orcish', 'mold_eater'], away:[], kept:['tough'],
        armor:1, left:[false, false, true]
    });
    expect(errors).toContain('Bad trait a: it gives itself, by way of a > b > a');
    expect(errors).toContain('Bad trait b: it gives itself, by way of b > a > b');
    expect(errors.some(e => e.includes('is a background\'s id too'))).toBe(true);
});

test('traits train and favor skills: a species\', as it\'s made; one gained later, then; lost, what it learned stays', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, human = hc.species.get('human');
        hc.traits.define({
            swimmer:{name:'Swimmer', trained:['swimming']}, climber:{name:'Climber', favored:['climbing']},
            old:{name:'Old', slotAdj:1}
        });
        human.traits = ['swimmer'];
        const p = g.addPiece('core', 'player', 3, 0), urchin = p.backgrounds[0].id,
            out = {made:[g.isTrained(p, 'swimming'), g.isTrained(p, 'climbing')],
                creation:g.creationSkills([urchin], null, 'human').train.includes('swimming')};
        g.gainTrait(p, 'climber');
        out.gained = [g.isTrained(p, 'climbing'), g.isFavored(p, 'climbing')];
        g.loseTrait(p, 'climber');
        out.lost = [g.hasTrait(p, 'climber'), g.isTrained(p, 'climbing'), g.isFavored(p, 'climbing')];
        out.old = !!hc.traits.get('old');
        return out;
    });
    expect(r).toEqual({made:[true, false], creation:false, gained:[true, true], lost:[false, true, true], old:false});
});

test('a sub-species\' statsAdj replaces its parent\'s stat by stat, and adjusts its own stats too (Maynard, 12-14)', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        hc.species.define({
            ...data.species,
            stocky:{name:'Stocky', stats:{str:[3, 10, 18], agl:[3, 10, 18]}, statsAdj:{str:[0, 2, 0], agl:[0, 2, 0]}},
            runty:{extends:'stocky', name:'Runty', stats:{agl:[3, 5, 18]}, statsAdj:{str:0}}
        });
        const of = id => (s => ({str:s.base.str, agl:s.base.agl}))(hc.species.get(id));
        done([of('stocky'), of('runty')]);
    })));
    // (Runty: str not adjusted, its own; agl its own 5, the parent's +2 on it)
    expect(r).toEqual([{str:12, agl:12}, {str:10, agl:7}]);
});

test('traits can give a natural attack, the skill it\'s made with and the corpse left; foods can be by trait (Maynard, 12-14)', async ({page}) => {
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, cake = hc.items.get('mold_cake');
        hc.traits.define({
            clawed:{name:'Clawed', damage:{slashing:[1, 6]}, attackSkill:'claws', corpse:'husk'},
            mold_eater:{name:'Mold Eater', resistance:{'poison.mold':1}}
        });
        // (A profile's traits, over its species' own bite and small corpse)
        hc.enemies.get('goblin').traits = ['clawed'];
        const gob = g.addPiece('core', 'enemy', 5, 0, null, 'goblin');
        // (Unarmed: a goblin may have a dagger)
        gob.inventory.items = [];
        cake.satiates = {mold_eater:77, '*':5};
        const out = {damage:gob.damage, skill:g.attackSkill(gob, null), corpse:g.templateOf(gob).corpse,
            // (A human, as it is, not as hungry as yours is)
            satiates:[gob, {species:'human'}].map(q => g.consumeEffects(q, cake).satiates)};
        g.leaveRemains(gob);
        out.remains = g.groundAt(5, 0)?.inventory.items.map(it => it.kind);
        return out;
    });
    expect(r).toEqual({damage:{slashing:[1, 6]}, skill:'claws', corpse:'husk', satiates:[77, 5], remains:['husk']});
});

test('the data: a hobgoblin is goblin kin, not a goblin: a goblinoid\'s bite, its own stats as written', async ({page}) => {
    const real = readData('entities.json5', {real:true}).species;
    const r = await page.evaluate(real => new Promise(done => hc.maps.loadIndex(data => {
        hc.species.define({...data.species, ...real});
        const s = hc.species.get('hobgoblin');
        done({damage:s.damage, skill:s.attackSkill, traits:hc.app.game.speciesTraits('hobgoblin').map(t => t.id),
            str:[s.ranges.str[0], s.base.str, s.ranges.str[1]], agl:[s.ranges.agl[0], s.base.agl, s.ranges.agl[1]]});
    })), real);
    expect(real.hobgoblin.extends).toBeUndefined();
    expect(r).toEqual({damage:{piercing:[1, 4]}, skill:'bite', traits:['creature_medium', 'goblinoid', 'mold_eater', 'carrion_eater', 'low_light_vision'],
        str:real.hobgoblin.stats.str, agl:real.hobgoblin.stats.agl});
});

test('a trait gives items (Maynard, 12-14): its gear once, as a creature\'s made, before an enemy\'s own, the best weapon equipped; what\'s innate in its body, with the trait', async ({page}) => {
    await clearBoard(page);
    const r = await page.evaluate(() => {
        // (What's innate in a body: not its blood sac, Maynard, 12-15)
        const g = hc.app.game, c = g.getPlayerCore(), kinds = list => list.map(it => it.kind).sort(), innate = it => it.kind !== 'body_fluid';
        // (A kind that's part of a creature: claws)
        hc.items.byId.set('claws_small', {...hc.items.get('dagger'), id:'claws_small', name:'small claws', innate:true,
            equipsInto:[['hand.claws']], role:'hand', hands:0});
        hc.traits.define({
            clawed:{name:'Clawed', items:[{kind:'claws_small', count:2}]},
            armed:{name:'Armed', items:['long_sword', 'claws_small']},
            kit:{name:'Kit', items:['rag']}
        });
        // (An enemy's profile's traits: its gear before its own dagger; the best of them all
        // equipped, as Equipment.bestWeapon has it (a goblin's not up to a long sword), and the
        // only one it keeps: Maynard, 12-27)
        Object.assign(hc.enemies.get('goblin'), {traits:['armed', 'clawed'], items:[{kind:'dagger', count:[1, 1], contents:[]}]});
        const gob = g.addPiece('core', 'enemy', 3, 0, null, 'goblin'),
            out = {
                carried:['dagger', 'long_sword'].map(k => gob.inventory.items.some(it => it.kind === k)),
                weapon:!!g.equippedIn(gob, 'weapon') && g.equippedIn(gob, 'weapon') === g.bestWeapon(gob),
                // (On its hands, while there's one free: see Dolls.js)
                body:gob.body.inventory.items.filter(innate).map(it => [it.kind, it.count, it.fromTrait]),
                on:gob.body.inventory.items.filter(innate).map(it => it.at?.[0] ?? null)
            };
        // (Gained later: what's innate, not its gear; lost, what's innate goes)
        const had = kinds(c.inventory.items);
        g.gainTrait(c, 'clawed');
        g.gainTrait(c, 'kit');
        out.gained = [kinds(c.inventory.items).join() === had.join(), kinds(c.body.inventory.items.filter(innate))];
        g.loseTrait(c, 'clawed');
        out.lost = kinds(c.body.inventory.items.filter(innate));
        // (A species' traits' gear, for a character too)
        hc.species.get('human').traits = ['kit'];
        const kid = g.addPiece('core', 'player', 1, 0, c.id);
        g.giveTraitItems(kid);
        out.kit = kid.inventory.items.some(it => it.kind === 'rag');
        // (Dead, what's innate stays in its body, not what can be taken)
        g.leaveRemains(gob);
        const corpse = g.groundAt(3, 0).inventory.items.find(it => it.inventory);
        out.corpse = [kinds(corpse.inventory.items).includes('claws_small'), kinds(corpse.body.inventory.items).includes('claws_small')];
        return out;
    });
    expect(r).toEqual({
        carried:[true, false], weapon:true,
        // (Each its own: a dagger's kind, so it wears, and doesn't stack)
        body:[['claws_small', 1, 'armed'], ['claws_small', 1, 'clawed'], ['claws_small', 1, 'clawed']],
        on:['doll/chest/arm#0/hand|hand.*|0', 'doll/chest/arm#1/hand|hand.*|0', null],
        gained:[true, ['claws_small', 'claws_small']], lost:[], kit:true, corpse:[false, true]
    });
});

test('an innate item kind isn\'t a fluid; it can hold things (a pocket: Maynard, 12-15)', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        hc.items.define({
            ...data.items,
            fang:{name:'fang', category:'weapon', volume:5, innate:true},
            ooze:{name:'ooze', category:'material', volume:1, fluid:true, innate:true},
            pouch_of_flesh:{name:'pouch of flesh', category:'container', volume:5, inventory:{capacity:2}, innate:true}
        });
        done(['fang', 'ooze', 'pouch_of_flesh'].map(id => hc.items.get(id)?.innate ?? null));
    })));
    expect(r).toEqual([true, null, true]);
});
