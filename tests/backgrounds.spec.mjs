import {test, expect} from '@playwright/test';
import {startGame, sheetTab, sheetTitle, T} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
});

// Runs fn (in the page) with init.json5's data, then puts its species, backgrounds,
// character block and enemies back as they were.
const withData = (page, fn) => page.evaluate(fn => new Promise(done => hc.maps.loadIndex(data => {
    const out = new Function('data', 'return (' + fn + ')(data);')(data);
    hc.species.define(data.species);
    hc.backgrounds.define(data.backgrounds);
    hc.character = hc.parseCharacter(data.character ?? {}, '');
    hc.defineEnemies(data.enemies, data.enemyGroups);
    done(out);
})), fn.toString());

test('backgrounds: urchin and reaver playable, denizen not; your pieces are human urchins, enemies denizens', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            plain = g.addPiece('core', 'enemy', 3, 0),
            gob = g.addPiece('core', 'enemy', 4, 0, null, 'goblin'),
            reaver = g.addPiece('core', 'enemy', 5, 0, null, 'goblin_reaver');
        return {
            playable:Object.fromEntries(['urchin', 'denizen', 'reaver'].map(id => [id, hc.backgrounds.get(id).playable])),
            you:[c.species, c.backgrounds],
            // (A creeper has no backgrounds of its own: a denizen.)
            enemies:[
                plain.backgrounds,
                gob.backgrounds.length === 1 && ['urchin', 'denizen'].includes(gob.backgrounds[0].id),
                reaver.backgrounds
            ]
        };
    });
    expect(r).toEqual({
        playable:{urchin:true, denizen:false, reaver:true}, you:['human', [{id:'urchin', picked:true}]],
        enemies:[[{id:'denizen', picked:false}], true, [{id:'reaver', picked:false}]]
    });
});

test('a species and a background fit if each allows the other', async ({page}) => {
    const r = await withData(page, () => {
        hc.species.define({
            human:{name:'Human', playable:true},
            gnome:{name:'Gnome', playable:true, backgrounds:['tinker', 'urchin']}
        });
        hc.backgrounds.define({
            urchin:{name:'Urchin', playable:true},
            tinker:{name:'Tinker', playable:true, species:['gnome']},
            knight:{name:'Knight', playable:true, species:['human', 'gnome']}
        });
        const g = hc.app.game, fits = (s, b) => g.backgroundFits(s, b);
        return [
            fits('human', 'urchin'), fits('human', 'tinker'), fits('human', 'knight'),
            fits('gnome', 'urchin'), fits('gnome', 'tinker'), fits('gnome', 'knight'),
            fits('elf', 'urchin'), fits('human', 'nobody')
        ];
    });
    // A knight allows gnomes, but gnomes don't allow knights; nothing fits what isn't there.
    expect(r).toEqual([true, false, true, true, true, false, false, false]);
});

test('your pieces get the backgrounds they\'re given, else the character block\'s, each pick its first choice', async ({page}) => {
    const r = await withData(page, () => {
        hc.species.define({
            human:{name:'Human', playable:true},
            gnome:{name:'Gnome', playable:true, backgrounds:['tinker']}
        });
        hc.backgrounds.define({
            wanderer:{name:'Wanderer'},
            urchin:{name:'Urchin', playable:true, species:['human']},
            tinker:{name:'Tinker', playable:true}
        });
        const g = hc.app.game, p = g.addPiece('core', 'player', 9, 9), out = [],
            given = id => [{id, picked:true}];
        const cases = [[undefined, undefined], ['gnome', undefined], ['gnome', given('urchin')], ['human', given('wanderer')]];
        for (const [s, b] of cases) {
            g.giveProfile(p, undefined, s, b);
            out.push(p.species + ' ' + g.backgroundIds(p).join(','));
        }
        g.removePiece(p);
        return out;
    });
    // (One picked from "*": the first playable one that fits. Given, whatever they are.)
    expect(r).toEqual(['human urchin', 'gnome tinker', 'gnome urchin', 'human wanderer']);
});

test('an enemy\'s backgrounds are its profile\'s block, picked at random: named ones whether they fit or not', async ({page}) => {
    const errors = [];
    page.on('console', m => {if (m.type() === 'error') errors.push(m.text());});
    const r = await withData(page, () => {
        hc.species.define({orc:{name:'Orc', backgrounds:['raider', 'brute', 'shaman', 'cook']}});
        hc.backgrounds.define({
            raider:{name:'Raider'},
            brute:{name:'Brute'},
            shaman:{name:'Shaman', species:['goblin']},
            cook:{name:'Cook'},
            denizen:{name:'Denizen'}
        });
        hc.enemies.define({
            orc:{name:'Orc', species:'orc', backgrounds:[[1, ['raider', 'shaman']], [1, '*']]},
            pair:{name:'Pair', species:'orc', backgrounds:[[2, '*']]},
            plain:{name:'Plain', species:'orc'},
            bad:{name:'Bad', species:'orc', backgrounds:['raider']}
        });
        const g = hc.app.game, ids = p => g.backgroundIds(p), seen = new Set(), pairs = new Set();
        for (let i = 0; i < 40; i++) {
            seen.add(ids(g.addPiece('core', 'enemy', 20 + i, 0, null, 'orc')).join(' '));
            pairs.add(ids(g.addPiece('core', 'enemy', 20 + i, 2, null, 'pair')).sort().join(' '));
        }
        return {
            seen:[...seen].sort(),
            pairs:[...pairs].sort(),
            plain:ids(g.addPiece('core', 'enemy', 0, 20, null, 'plain')),
            bad:!!hc.enemies.get('bad'),
            given:(() => {
                const p = g.addPiece('core', 'enemy', 4, 20);
                g.giveProfile(p, 'orc', undefined, [{id:'cook', picked:true}]);
                return ids(p);
            })()
        };
    });
    // The shaman is only for goblins, but named; "*" is what fits and its block doesn't name
    // (for the orc, a brute or a cook, not a raider or a shaman); two of them, never the
    // same one twice. An orc doesn't allow a denizen (the default), but it's named.
    expect(r).toEqual({
        seen:['raider brute', 'raider cook', 'shaman brute', 'shaman cook'],
        pairs:['brute cook', 'brute raider', 'cook raider'],
        plain:['denizen'], bad:false, given:['cook']
    });
    expect(errors).toContain('Bad enemy bad: backgrounds: should be a background block: ' +
        '[[count, a background id, a list of them, or "*"], ...] (it\'s ["raider"])');
});

test('the character block: given ones whether they fit or not, picks from fewer than their count get as many as there are', async ({page}) => {
    const r = await withData(page, () => {
        hc.species.define({human:{name:'Human', playable:true}});
        hc.backgrounds.define({
            adventurer:{name:'Adventurer', statsAdj:{con:[0, 1, 0]}},
            urchin:{name:'Urchin', playable:true, statsAdj:{dex:[0, 1, 0]}},
            soldier:{name:'Soldier', playable:true, statsAdj:{str:[0, 1, 0], dex:[0, 1, 0]}},
            hermit:{name:'Hermit'}
        });
        const g = hc.app.game,
            block = picks => hc.parseCharacter({backgrounds:picks}, 'Test'),
            slots = picks => g.characterSlots('human', block(picks)),
            all = (picks, picked) => g.characterBackgrounds({species:'human', backgrounds:picked}, block(picks));
        return {
            slots:slots([[1, 'adventurer'], [1, '*'], [1, ['hermit', 'urchin']]]),
            all:all([[1, 'adventurer'], [3, '*']], ['soldier']),
            none:all([], []),
            zero:all([[0, 'adventurer'], [0, '*']], []),
            baseline:g.baselineStats('human', ['adventurer', 'urchin', 'soldier']),
            bad:[[[1]], [['1', 'urchin']], [[1, ['*']]], [[1, '']], 'urchin'].map(block)
        };
    });
    expect(r.slots).toEqual([
        {fixed:'adventurer', count:1}, {count:1, choices:['soldier']}, {count:1, choices:['hermit', 'urchin']}
    ]);
    // Two left for three: both, the one picked first
    expect(r.all).toEqual([{id:'adventurer', picked:false}, {id:'soldier', picked:true}, {id:'urchin', picked:true}]);
    expect(r.none).toEqual([]);
    expect(r.zero).toEqual([]);
    // They add up
    expect(r.baseline).toMatchObject({str:11, dex:12, con:11});
    expect(r.bad).toEqual([null, null, null, null, null]);
});

test('a new character has what its block gives, the picked first; each one\'s items in turn, the first to equip a slot keeping it, what\'s left at its feet', async ({page}) => {
    const r = await withData(page, () => {
        hc.backgrounds.define({
            ...Object.fromEntries(hc.backgrounds.list().map(b => [b.id, {name:b.name, playable:b.playable}])),
            kit:{name:'Kit', items:['club', 'flask']},
            fencer:{name:'Fencer', playable:true, items:['long_sword']}
        });
        const g = hc.app.game, ch = {...g.character, backgrounds:['fencer']};
        const block = hc.parseCharacter({backgrounds:[[1, 'kit'], [1, ['fencer', 'urchin']]]}, 'Test');
        g.mapDef = g.gameMap.def = {...g.gameMap.def, character:block};
        g.character = {...ch, stats:g.baselineStats(ch.species, ['kit', 'fencer'])};
        g.character.stats.int += g.creationPoints();
        const problem = g.characterProblem(g.character);
        g.reset();
        const c = g.getPlayerCore();
        return {
            problem, backgrounds:c.backgrounds,
            // (~: only held, to carry it, Maynard, 12-15: the kit has nothing else to carry it
            // in; what there's no hand for left at its feet, !, Maynard, 12-16)
            items:c.inventory.items.map(it => it.kind + (it.held ? '~' : it.equipped ? '*' : '')),
            feet:g.groundAt(c.x, c.y)?.inventory.items.map(it => it.kind + (it.left ? '!' : ''))
        };
    });
    expect(r).toEqual({
        problem:'', backgrounds:[{id:'kit', picked:false}, {id:'fencer', picked:true}],
        items:['club*', 'flask~'], feet:['long_sword!']
    });
});

test('a map\'s own character block takes the place of the data\'s', async ({page}) => {
    await page.route('**/data/gamemap/warrens.json5', route => route.fulfill({status:200, body:JSON.stringify({
        tileGenerator:{type:'proximity'}, spawnGenerator:{type:'proximity'}, enemyAI:{type:'squad'},
        character:{backgrounds:[[1, 'soldier']]}
    })}));
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('warrens', m => {
        const g = hc.app.game;
        g.gameMap.def = {...g.gameMap.def, character:m.character};
        const ids = g.characterBackgrounds({species:'human', backgrounds:[]}).map(b => b.id);
        g.gameMap.def = {...g.gameMap.def, character:undefined};
        done([m.character, ids, g.characterBackgrounds({species:'human', backgrounds:['urchin']}).map(b => b.id)]);
    })));
    expect(r).toEqual([{backgrounds:[{count:1, ids:['soldier'], fixed:true}]}, ['soldier'], ['urchin']]);
});

test('the character sheet is titled with the piece\'s name (Maynard, 12-18), its species and all its backgrounds on its page', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.selectedId = c.id;
        c.backgrounds = [{id:'denizen', picked:false}, ...c.backgrounds];
    });
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    const names = await page.evaluate(() => ['denizen', 'urchin'].map(id => hc.backgrounds.get(id).name));
    const line = page.getByText(T('sheet-backgrounds'), {exact:true}).locator('xpath=..');
    await expect(line).toContainText(names.join(', '));
    const [name, species] = await page.evaluate(() => [hc.app.game.getPlayerCore().name, hc.species.get('human').name]);
    expect(await sheetTitle(page)).toBe(name);
    await expect(page.getByText(T('sheet-species'), {exact:true}).filter({visible:true}).locator('xpath=..')).toContainText(species);
});

test('a background adjusts its species\' base stats: the baseline, kept in the species\' range; its old statAdj is an error', async ({page}) => {
    const r = await withData(page, () => {
        hc.species.define({
            human:{name:'Human', playable:true},
            gnome:{name:'Gnome', playable:true, stats:{str:[3, 7, 8]}}
        });
        hc.backgrounds.define({
            smith:{name:'Smith', playable:true, statsAdj:{str:[0, 2, 0], cha:[0, -2, 0]}},
            bad:{name:'Bad', statsAdj:{luck:[0, 1, 0]}},
            worse:{name:'Worse', statsAdj:{str:[0, 1.5, 0]}},
            old:{name:'Old', statAdj:{str:1}}
        });
        const g = hc.app.game, p = g.addPiece('core', 'player', 9, 9),
            human = g.baselineStats('human', ['smith']), gnome = g.baselineStats('gnome', ['smith']);
        g.giveProfile(p, undefined, 'human', [{id:'smith', picked:true}]);
        const out = {human:[human.str, human.cha, human.agl], gnome:gnome.str, piece:[p.stats.str, p.stats.cha],
            range:g.creationRange('human', ['smith'], 'str'),
            bad:[!!hc.backgrounds.get('bad'), !!hc.backgrounds.get('worse'), !!hc.backgrounds.get('old')]};
        g.removePiece(p);
        return out;
    });
    // A gnome's str is at most 8. The range is 2 below and 3 above the baseline (12).
    expect(r).toEqual({human:[12, 8, 10], gnome:8, piece:[12, 8], range:[10, 15], bad:[false, false, false]});
});

test('a species\' skills and morale are all of its creatures\', a sub-species\' too; an enemy\'s own on top; a field no species has is warned of (Maynard, 12-28)', async ({page}) => {
    const warned = [];
    page.on('console', m => m.type() === 'warning' && warned.push(m.text()));
    const r = await withData(page, () => {
        hc.species.define({
            human:{name:'Human', playable:true},
            grub:{name:'Grub', trained:['dodge'], favored:['throwing'], morale:0, armour:3},
            beetle:{extends:'grub', name:'Beetle'}
        });
        hc.defineEnemies({
            creeper:{name:'Creeper', species:'human'},
            beetle:{name:'Beetle', species:'beetle', favored:['short_blades']},
            coward:{name:'Coward', species:'beetle', morale:50}
        }, {});
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 9, 9, null, 'beetle'), out = {
            trained:['dodge', 'throwing', 'short_blades'].map(id => g.isTrained(e, id)), favored:g.favoredSkills(e).sort(),
            picks:g.creationSkills([], null, 'beetle').train.filter(id => ['dodge', 'throwing', 'short_blades'].includes(id)),
            morale:['beetle', 'coward'].map(id => hc.enemies.get(id).morale ?? hc.species.get('beetle').morale)
        };
        g.removePiece(e);
        return out;
    });
    expect(r).toEqual({trained:[true, true, true], favored:['short_blades', 'throwing'], picks:['short_blades'], morale:[0, 50]});
    expect(warned.filter(w => /which no species does/.test(w))).toEqual(['Species grub has armour, which no species does: it does nothing', 'Species beetle has armour, which no species does: it does nothing']);
});
