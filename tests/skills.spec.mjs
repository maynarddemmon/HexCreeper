import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, T, readData, CANCEL, CONFIRM, ICONS, START, tabBtn, sheetTab} from './helpers.mjs';

// Skills (see js/hc/model/Skills.js). On a cleared board (see clearBoard: your core
// unarmed, hitting for 1; every attack hits), your core alone, with no skills, the skill
// rules as the data has them but for any given, and the XP rules pinned (xpToLevel 1000 so
// nothing levels up).
const setup = (page, rules = {}) => page.evaluate(rules => {
    const g = hc.app.game, c = g.getPlayerCore();
    for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
    Object.assign(g.gameMap.rules, {
        skillLevelXp:'10 * Math.pow(1.08, level)', trainedStartLevel:1, baseSkillValue:'skill + ability + modifiers',
        xpMultiplierUntrained:0.5, xpMultiplierFavored:1.05, xpDamageShare:0.25, xpDefendShare:0.25, xpKillShare:0.5,
        xpDefendStep:'0.2 * stopped', xpToLevel:'1000'
    }, rules);
    c.skills = {};
    c.xp = 0;
}, rules);

test('the data: every skill in a group, every item that\'s held, thrown or armors with a skill (a ring, or crampons, need none), every background\'s skills trainable', async ({page}) => {
    const problems = await startGame(page, {realData:true});
    const r = await page.evaluate(() => {
        const groups = hc.skillGroups().map(g => g.id);
        return {
            groups:hc.skills.list().filter(s => !groups.includes(s.group)).map(s => s.id),
            items:hc.items.list().filter(it => hc.needsSkill(it) && !hc.subcategorySkill(it.subcategory)).map(it => it.id),
            // (Those with an "equip" that need none)
            none:hc.items.list().filter(it => it.equip && !hc.needsSkill(it)).map(it => it.id),
            backgrounds:hc.backgrounds.list().filter(b => b.playable).flatMap(b => [...b.trained, ...b.favored])
                .filter(id => !hc.skills.get(id) || hc.skills.get(id).npcOnly || hc.skills.get(id).innate),
            luck:hc.skills.get('luck')?.innate,
            // (The skills the code uses: see hc.js)
            code:Object.entries(hc).filter(([name]) => name.startsWith('SKILL_')).map(([, id]) => id)
        };
    });
    expect(r).toEqual({groups:[], items:[], none:['crampons', 'ring_of_fire', 'ring_of_ice', 'necklace_of_acid_resistance'], backgrounds:[], luck:true, code:expect.arrayContaining(['luck', 'dodge', 'tinkering'])});
    expect(r.code.filter(id => !readData('skills.json5').skills[id])).toEqual([]);
    expect(problems.warnings).toEqual([]);
    expect(Object.keys(readData('skills.json5').skills)).toHaveLength(33);
});

test('a skill the code uses that the data hasn\'t is warned of', async ({page}) => {
    const problems = await startGame(page);
    await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        const {luck, tinkering, ...rest} = data.skills;
        hc.defineSkills(rest, data.skillGroups);
        hc.defineSkills(data.skills, data.skillGroups);
        done([luck, tinkering]);
    })));
    expect(problems.warnings.filter(w => w.startsWith('The code uses skill'))).toEqual([
        'The code uses skill luck which there is none of', 'The code uses skill tinkering which there is none of'
    ]);
});

// A skill's cell in column col of the character sheet's grid, and its Trained and Favored
// boxes, by its name
const skillCell = (page, id, col) => page.locator(`[data-skill="${id}"] [data-col="${col}"]`),
    // (What it says is available for skills, as the sheet puts it: n of each)
    available = (points, trained, favored) => {
        const say = (key, n) => n ? [T('sheet-available-' + key + (n === 1 ? '-1' : ''), n)] : [];
        return [...say('points', points), ...say('trained', trained), ...say('favored', favored)].join(', ') ||
            T('sheet-available-none');
    },
    availableRow = page => page.locator('.myt-SheetRow').filter({has:page.getByText(T('sheet-available'), {exact:true})}).filter({visible:true}),
    rowColor = (page, id) => page.locator(`[data-skill="${id}"]`).evaluate(r => getComputedStyle(r).backgroundColor),
    // The tooltip pointing at the middle of a skill's cell shows: what's there's (so nothing
    // may cover the cell's own)
    tipAt = (page, id, col) => skillCell(page, id, col).evaluate(cell => {
        cell.scrollIntoView({block:'center'});
        const r = cell.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('[title]')?.title ?? null;
    }),
    trainedBox = (page, name) => page.getByRole('checkbox', {name:T('sheet-skill-trained-box', name), exact:true}),
    favoredBox = (page, name) => page.getByRole('checkbox', {name:T('sheet-skill-favored-box', name), exact:true});

test.describe('on a cleared board', () => {
    test.beforeEach(async ({page}) => {
        await startGame(page);
        await clearBoard(page);
    });
    
    test('a skill\'s level: trainedStartLevel if it\'s trained, its levels from XP (skillLevelXp each), and bought ones, at most 100', async ({page}) => {
        await setup(page, {skillLevelXp:'10', trainedStartLevel:2});
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            const at = () => [g.skillLevel(c, 'clubs'), g.skillProgress(c, 'clubs')];
            out.push(at());                                   // nothing in it
            c.skills.clubs = {xp:2500, trained:false, favored:false, bought:0};
            out.push(at());                                   // 25 xp: 2 levels, half way to the next
            g.trainSkill(c, 'clubs');
            out.push(at());
            c.skills.clubs.bought = 3;
            out.push(at());
            c.skills.clubs.xp = 1e9;
            out.push(at());                                   // as far as it goes
            // Its value: the baseSkillValue rule's, of its level, its ability (clubs: str) and modifiers
            c.skills.clubs.xp = 0;
            out.push(g.skillValue(c, 'clubs', 4) - c.stats.str);
            g.gameMap.rules.baseSkillValue = 'skill * 2 + ability - modifiers';
            out.push(g.skillValue(c, 'clubs', 4) - c.stats.str);
            return out;
        });
        expect(r).toEqual([
            [0, {xp:0, need:1000}], [2, {xp:500, need:1000}], [4, {xp:500, need:1000}], [7, {xp:500, need:1000}],
            [100, null],
            5 + 4, 10 - 4
        ]);
    });
    
    test('a skill gets what it earns times xpMultiplierUntrained untrained and xpMultiplierFavored favored; your xp is what they get', async ({page}) => {
        await setup(page);
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [],
                gain = (skill, xp) => {
                    const was = c.xp;
                    g.gainXp(c, new Map([[skill, xp]]));
                    return c.xp - was;
                };
            out.push(gain('clubs', 1000));          // untrained: half
            g.trainSkill(c, 'clubs');
            out.push(gain('clubs', 1000));
            g.favorSkill(c, 'clubs');
            out.push(gain('clubs', 1000));          // favored: 5% more
            out.push(gain('lockpicking', 1000));    // can't be used untrained: nothing
            out.push(c.skills.clubs.xp, c.skills.lockpicking?.xp ?? 0);
            return out;
        });
        expect(r).toEqual([500, 1000, 1050, 0, 2550, 0]);
    });
    
    test('xp for no skill (a goal\'s, what\'s shared along links) goes to the favored skills, equally, or else to Luck', async ({page}) => {
        await setup(page, {xpMultiplierFavored:1});
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            const xps = () => Object.fromEntries(Object.entries(c.skills).map(([id, s]) => [id, s.xp]));
            g.gainXp(c, 1000);
            out.push(xps());
            g.favorSkill(c, 'dodge');
            g.gainXp(c, 1000);
            out.push(xps());
            g.favorSkill(c, 'clubs');
            g.gainXp(c, 1001);
            out.push(xps(), c.xp);
            // (Luck: everyone's trained in it, and it can't be favored)
            g.favorSkill(c, 'luck');
            out.push(g.isTrained(c, 'luck'), g.isFavored(c, 'luck'));
            return out;
        });
        expect(r).toEqual([
            {luck:1000}, {luck:1000, dodge:1000}, {luck:1000, dodge:1500, clubs:501}, 3001, true, false
        ]);
    });
    
    test('an enemy\'s damage share pays the skill that hurt it, by the HP it took: once paid, gone, healed or not; its kill share goes to the killing blow\'s', async ({page}) => {
        await setup(page, {xpMultiplierUntrained:1});
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            // A goblin (5 HP, 5 xp: 1.25 for damage, 1.25 defending, 2.5 the kill) next to your
            // core, which hits for 1 unarmed
            // (With the points to act again, so the turn doesn't end and the goblin strike back)
            const e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin'),
                hit = () => {
                    c.ap = 1000;
                    g.playerAttack(c, 1, 0);
                    return [g.hpOf(e), c.xp];
                };
            out.push(hit());                        // a fifth of its HP: a fifth of 1.25
            g.setHp(e, 5);
            for (let i = 0; i < 4; i++) out.push(hit());
            out.push(e.xpPaid, hit());              // all its damage share paid: the kill share only
            out.push(c.skills.unarmed.xp, g.pieces.has(e.id));
            out.push(g.combatLog.filter(l => l.kind === 'xp').map(l => l.skills));
            return out;
        });
        expect(r).toEqual([
            [4, 25], [4, 50], [3, 75], [2, 100], [1, 125], {damage:125, defend:0}, [0, 375], 375, false,
            [...Array(5).fill([['unarmed', 25]]), [['unarmed', 250]]]
        ]);
    });
    
    test('an enemy\'s defend share pays xpDefendStep of it for each attack of its stopped: a miss Dodge, a soaked hit the armor worn, by its armor', async ({page}) => {
        await setup(page, {xpMultiplierUntrained:1});
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [],
                e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin'),
                attack = () => {
                    g.strike(e, c);
                    g.settleXp();
                    return Object.fromEntries(Object.entries(c.skills).map(([id, s]) => [id, s.xp]));
                };
            // Misses: a fifth of its defend share each (1.25 xp)
            g.gameMap.rules.hitMin = g.gameMap.rules.hitMax = 0;
            out.push(attack(), attack());
            // Hits its armor takes all of (4: a goblin does 1 to 4, pinned to 3): split by
            // armor, 2 and 2
            g.gameMap.rules.hitMin = g.gameMap.rules.hitMax = 100;
            g.gameMap.rules.damageRoll = '3';
            for (const kind of ['leather_armor', 'wooden_shield']) g.giveItem(c, g.makeItem(kind));
            g.equipAll(c);
            out.push(g.armorSkills(c).map(([id, armor]) => id + ' ' + armor).sort());
            out.push(attack(), attack(), attack());
            // and only as much as is left: none, after five
            out.push(attack(), e.xpPaid, g.hpOf(c));
            return out;
        });
        expect(r).toEqual([
            {dodge:25}, {dodge:50},
            ['light_armor 2', 'shields 2'],
            {dodge:50, light_armor:13, shields:12}, {dodge:50, light_armor:26, shields:24},
            {dodge:50, light_armor:39, shields:36},
            {dodge:50, light_armor:39, shields:36}, {damage:0, defend:125}, 2
        ]);
    });
    
    test('the skill an attack uses: Throwing for a throw, else what it\'s made with\'s (by its subcategory), else Unarmed', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            out.push(g.attackSkill(c, null));
            const dagger = g.makeItem('dagger');
            g.giveItem(c, dagger);
            g.equipAll(c);
            out.push(g.attackSkill(c, null), g.attackSkill(c, {kind:'thrown', item:dagger}), g.itemSkill(dagger));
            c.inventory.items = [];
            g.giveItem(c, g.makeItem('short_bow'));
            g.equipAll(c);
            // (A bow next to it: its own damage, unarmed)
            out.push(g.attackSkill(c, {kind:'ranged'}), g.attackSkill(c, {kind:'melee'}));
            const kinds = ['spear', 'quarterstaff', 'chain_shirt', 'leather_boots', 'sling'];
            out.push(kinds.map(k => g.itemSkill(g.makeItem(k))));
            return out;
        });
        expect(r).toEqual([
            'unarmed', 'short_blades', 'throwing', 'short_blades', 'bows', 'unarmed',
            ['polearms', 'staves', 'heavy_armor', 'light_armor', 'slings']
        ]);
    });
    
    test('enemies don\'t learn; one is built as a character of its level: that much xp, shared by its trained skills, a favored one twice', async ({page}) => {
        await setup(page, {skillLevelXp:'10', xpToLevel:'Math.ceil(35 * level + 15 * Math.pow(1.35, level - 1))'});
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            hc.enemies.byId.set('goblin', {
                ...hc.enemies.get('goblin'), level:3, trained:['clubs'], favored:['dodge'], skills:{bows:5}
            });
            const e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin');
            // (Its own attacks earn it nothing.)
            g.gameMap.rules.hitMin = g.gameMap.rules.hitMax = 0;
            g.strike(e, c);
            g.settleXp();
            return [e.skills, ['clubs', 'dodge', 'bows', 'luck'].map(id => g.skillLevel(e, id))];
        });
        // Level 3: 50 + 91 xp (to level 2, then 3), in four shares, and 2 skill points, on
        // what it favors
        expect(r).toEqual([
            {
                clubs:{xp:3525, trained:true, favored:false, bought:0},
                dodge:{xp:7050, trained:true, favored:true, bought:2},
                bows:{xp:3525, trained:true, favored:false, bought:5}
            },
            [1 + 3, 1 + 7 + 2, 1 + 3 + 5, 1]
        ]);
    });
    
    // Runs fn (in the page) with init.json5's data, then puts its backgrounds and character
    // block back as they were.
    const withData = (page, fn) => page.evaluate(fn => new Promise(done => hc.maps.loadIndex(data => {
        const out = new Function('data', 'return (' + fn + ')(data);')(data);
        hc.backgrounds.define(data.backgrounds);
        hc.character = hc.parseCharacter(data.character ?? {}, '');
        done(out);
    })), fn.toString());
    
    test('character creation trains a skill the backgrounds don\'t, and favors one they train or that, that they don\'t favor', async ({page}) => {
        const r = await withData(page, () => {
            hc.backgrounds.define({
                ...Object.fromEntries(hc.backgrounds.list().map(b => [b.id, {name:b.name, playable:b.playable}])),
                fencer:{name:'Fencer', playable:true, trained:['long_blades'], favored:['dodge']}
            });
            const g = hc.app.game,
                can = g.creationSkills(['fencer'], 'clubs'),
                base = g.baselineStats('human', ['fencer']),
                stats = {...base, int:base.int + g.creationPoints()},
                ch = {name:'Vex', description:'', species:'human', backgrounds:['fencer'], stats},
                problem = picks => g.characterProblem({...ch, ...picks});
            g.character = {...ch, train:'clubs', favor:'clubs'};
            g.reset();
            const c = g.getPlayerCore();
            return {
                train:['long_blades', 'dodge', 'luck', 'clubs'].map(id => can.train.includes(id)),
                favor:can.favor,
                problems:[
                    problem({train:'clubs', favor:'long_blades'}), problem({train:'clubs', favor:'clubs'}),
                    problem({train:'dodge', favor:'clubs'}), problem({train:'clubs', favor:'dodge'}),
                    problem({train:'clubs', favor:'luck'}),
                    problem({favor:'long_blades'}), problem({train:'clubs'})
                ],
                skills:Object.fromEntries(Object.entries(c.skills).map(([id, s]) => [id, [s.trained, s.favored]]))
            };
        });
        expect(r).toEqual({
            train:[false, false, false, true],
            favor:['long_blades', 'clubs'],
            problems:['', '', 'skills', 'skills', 'skills', 'skills', 'skills'],
            skills:{long_blades:[true, false], dodge:[true, true], clubs:[true, true]}
        });
    });
    
    test('skills and what\'s been paid of an enemy\'s shares are saved', async ({page}) => {
        await setup(page);
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(),
                e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin');
            g.favorSkill(c, 'clubs');
            g.gainXp(c, new Map([['clubs', 700], ['dodge', 300]]));
            c.ap = 1000;
            g.playerAttack(c, 1, 0);
            const was = [structuredClone(c.skills), {...e.xpPaid}];
            g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            return [was, [g.getPlayerCore().skills, g.pieces.get(e.id).xpPaid]];
        });
        expect(r[1]).toEqual(r[0]);
        expect(r[0][1]).toEqual({damage:25, defend:0});
    });
    
    test('the character sheet\'s grid has every skill a character can have: its level, value, training (lit up) and XP; those it can\'t use at the bottom', async ({page}) => {
        await setup(page, {skillLevelXp:'10'});
        await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            g.favorSkill(c, 'clubs');
            g.gainXp(c, new Map([['clubs', 2000], ['unarmed', 300]]));
        });
        await page.keyboard.press('Shift+K');   // (its Skills: Maynard, 12-18)
        const str = await page.evaluate(() => hc.app.game.getPlayerCore().stats.str),
            agl = await page.evaluate(() => hc.app.game.getPlayerCore().stats.agl),
            texts = (id, cols) => Promise.all(cols.map(col => skillCell(page, id, col).innerText()));
        await expect(sheetTab(page, 'skills')).toBeVisible();
        // Clubs: 21 xp, 2 levels from it, and trained and favored; Unarmed: 1.5 xp, untrained
        expect(await texts('clubs', ['group', 'name', 'level', 'value'])).toEqual(['Weapons', 'Clubs', '3', String(3 + str)]);
        expect(await texts('unarmed', ['level', 'value'])).toEqual(['0', String(Math.floor((str + agl) / 2))]);
        // Its XP a bar, the numbers its tooltip; its level's parts its level's tooltip, and its
        // value's (its level, and its ability, with the stats that make that) its value's:
        // each its cell's, which nothing covers
        await expect(skillCell(page, 'clubs', 'xp')).toHaveAttribute('title', T('sheet-skill-xp', '1', '10'));
        await expect(skillCell(page, 'unarmed', 'xp')).toHaveAttribute('title', T('sheet-skill-xp', '1.5', '10'));
        const levelTip = T('tip-sheet-skill-level', 1, T('sheet-skill-start-trained'), 2, 0),
            valueTip = T('tip-sheet-skill-value', 3, str, T('stat-str')),
            luckLevel = await page.evaluate(() => hc.app.game.skillLevel(hc.app.game.getPlayerCore(), 'luck'));
        await expect(skillCell(page, 'clubs', 'level')).toHaveAttribute('title', levelTip);
        await expect(skillCell(page, 'clubs', 'value')).toHaveAttribute('title', valueTip);
        await expect(skillCell(page, 'unarmed', 'value')).toHaveAttribute('title',
            T('tip-sheet-skill-value', 0, (str + agl) / 2, `(${T('stat-str')} + ${T('stat-agl')}) / 2`));
        await expect(skillCell(page, 'luck', 'value')).toHaveAttribute('title',
            T('tip-sheet-skill-value-plain', luckLevel, 0));
        expect([await tipAt(page, 'clubs', 'level'), await tipAt(page, 'clubs', 'value')])
            .toEqual([levelTip, valueTip]);
        // Just showing, nothing can be changed: ✓ for what's trained and favored, no boxes
        await expect(page.getByRole('checkbox')).toHaveCount(0);
        expect(await texts('clubs', ['trained', 'favored'])).toEqual([ICONS.ICON_CHECKED, ICONS.ICON_CHECKED]);
        expect(await texts('unarmed', ['trained', 'favored'])).toEqual(['', '']);
        expect(await texts('luck', ['trained', 'favored'])).toEqual([ICONS.ICON_CHECKED, '']);
        // Lit up: a favored skill more than a trained one, which is more than one that isn't
        await page.mouse.move(0, 0);
        const [favored, trained, neither] = [await rowColor(page, 'clubs'), await rowColor(page, 'luck'),
            await rowColor(page, 'unarmed')];
        expect(new Set([favored, trained, neither]).size).toBe(3);
        // Every skill but Bite and Claws (npcOnly); those that can't be used untrained last
        // (Fletching and Lockpicking; Maynard, 12-20, the crafts, Harvesting, Butchering,
        // Camping, Cooking and First Aid too), with no level, value or XP
        const unusable = ['armorsmithing', 'butchering', 'camping', 'cooking', 'first_aid', 'fletching', 'harvesting',
                'leatherworking', 'lockpicking', 'tinkering', 'weaponsmithing'],
            last = list => [...list.slice(-unusable.length)].sort();
        const ids = await page.locator('[data-skill]').evaluateAll(rows => rows.map(r => r.dataset.skill));
        expect(ids.length).toBe(31);
        expect(ids).not.toContain('bite');
        expect(last(ids)).toEqual(unusable);
        expect(await texts('lockpicking', ['level', 'value'])).toEqual(Array(2).fill(T('sheet-skill-none')));
        await expect(skillCell(page, 'lockpicking', 'xp')).not.toHaveAttribute('title', /./);
        // Sorted by a heading: ascending, then (again) descending; those it can't use still last
        const order = () => page.locator('[data-skill]').evaluateAll(rows => rows.map(r => r.dataset.skill));
        await page.locator('[data-sort="level"]').click();
        expect((await order()).at(-unusable.length - 1)).toBe('clubs');
        expect(last(await order())).toEqual(unusable);
        await page.locator('[data-sort="level"]').click();
        expect((await order())[0]).toBe('clubs');
        expect(last(await order())).toEqual(unusable);
        // (The skills' own: Maynard, 12-20, the Inventory's lists, under their tab, sort by name too)
        await page.locator('[data-sort="name"]').filter({visible:true}).click();
        expect((await order()).slice(0, 3)).toEqual(['axes', 'bows', 'climbing']);
    });
    
    test('creating a character: Trained on a skill to train, then Favored on one to favor, the one trained if what was can\'t be', async ({page}) => {
        await button(page, T('lbl-new-game')).click();
        await button(page, START).click();
        await tabBtn(page, 'skills').click();
        const confirm = button(page, CONFIRM);
        // The last made (TEST_CHARACTER): Polearms, and Polearms; Luck everyone has
        await expect(trainedBox(page, 'Polearms')).toBeChecked();
        await expect(favoredBox(page, 'Polearms')).toBeChecked();
        // (What can't be changed shows as ✓ or nothing, with no box)
        await expect(trainedBox(page, 'Luck')).toHaveCount(0);
        await expect(skillCell(page, 'luck', 'trained')).toHaveText(ICONS.ICON_CHECKED);
        // Training Clubs, Polearms can't be favored (the tests' urchin trains nothing): Clubs
        await trainedBox(page, 'Clubs').check();
        await expect(trainedBox(page, 'Polearms')).not.toBeChecked();
        await expect(favoredBox(page, 'Clubs')).toBeChecked();
        await expect(favoredBox(page, 'Polearms')).toHaveCount(0);
        await expect(availableRow(page)).toContainText(available(0, 0, 0));
        // With none to train, none can be favored, and it can't be made; Clubs isn't lit up
        const lit = await rowColor(page, 'clubs');
        await trainedBox(page, 'Clubs').uncheck();
        await expect(availableRow(page)).toContainText(available(0, 1, 0));
        expect(await rowColor(page, 'clubs')).not.toBe(lit);
        await expect(favoredBox(page, 'Clubs')).toHaveCount(0);
        await expect(skillCell(page, 'clubs', 'favored')).toHaveText('');
        await expect(confirm).toHaveClass(/disabled/);
        await trainedBox(page, 'Clubs').check();
        await expect(favoredBox(page, 'Clubs')).toBeChecked();
        await confirm.click();
        const r = await page.evaluate(() => {
            const c = hc.app.game.getPlayerCore();
            return [Object.keys(c.skills).sort(), hc.app.game.character.train, hc.app.game.character.favor];
        });
        expect(r).toEqual([['clubs'], 'clubs', 'clubs']);
    });

});

// Combat by skill, on a cleared board (see clearBoard: your core with no weapon, every
// attack hitting), with the game's combat rules as the data has them (the tests' are as
// combat was before skills), skillLevelXp pinned to 10 a level.
test.describe('in combat', () => {
    test.beforeEach(async ({page}) => {
        await startGame(page);
        await clearBoard(page);
        await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            Object.assign(g.gameMap.rules, {
                skillLevelXp:'10', trainedStartLevel:1, baseSkillValue:'skill + ability + modifiers',
                meleeAccuracy:'value', thrownAccuracy:'value', rangedAccuracy:'value', defense:'dodge',
                damageBonus:'(str - 10) / 2 + Math.max(0, skill) / 10',
                thrownDamageBonus:'((str - 10) + (dex - 10)) / 4 + Math.max(0, skill) / 10',
                untrainedPenalties:{unarmed:-3, short_blades:-3, throwing:-2, dodge:-1, shields:-3},
                wornArmorBonus:'skill / 10', wornDefenseBonus:'skill / 4'
            });
            c.skills = {};
            c.stats = {...c.stats, str:12, agl:10, dex:14};
        });
    });
    
    test('accuracy is the attack\'s skill\'s value, defense Dodge\'s; untrained, a skill starts at its untrainedPenalties', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            // Unarmed (str 12, agl 10: 11 from them), untrained: -3
            out.push([g.attackSkill(c, null), g.skillLevel(c, 'unarmed'), g.accuracyOf(c)]);
            g.trainSkill(c, 'unarmed');
            c.skills.unarmed.xp = 2000;              // 2 levels
            out.push([g.skillLevel(c, 'unarmed'), g.accuracyOf(c)]);
            // A dagger: Short Blades ((str + dex) / 2: 13), untrained; thrown, Throwing (dex 14), untrained
            const dagger = g.makeItem('dagger');
            g.giveItem(c, dagger);
            g.equipAll(c);
            out.push([g.accuracyOf(c), g.accuracyOf(c, {kind:'thrown', item:dagger, adj:0})]);
            // Defense: Dodge (agl 10), untrained, then trained with 4 levels
            out.push(g.defenseOf(c));
            g.trainSkill(c, 'dodge');
            c.skills.dodge.xp = 4000;
            out.push(g.defenseOf(c));
            // (A skill with no penalty starts at 0 untrained)
            out.push(g.skillLevel(c, 'axes'));
            return out;
        });
        expect(r).toEqual([['unarmed', -3, 8], [3, 14], [10, 12], 9, 15, 0]);
    });
    
    test('a creature with no weapon attacks with its species\' attackSkill (a creeper Claws), else Unarmed', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(),
                e = g.addPiece('core', 'enemy', 1, 0, null, 'creeper');
            return [
                g.attackSkill(e, null), hc.skills.get('claws').npcOnly, g.attackSkill(c, null),
                hc.species.get('creeper').attackSkill
            ];
        });
        expect(r).toEqual(['claws', true, 'unarmed', 'claws']);
    });
    
    test('the damage bonus is of the attack\'s skill too: a tenth of its level, nothing for one below 0', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            c.damage = {bludgeoning:[1, 4]};
            out.push(g.damageRange(c));                // str 12: +1; Unarmed -3: nothing
            g.trainSkill(c, 'unarmed');
            c.skills.unarmed.xp = 19000;               // level 1 + 19: +2
            out.push(g.damageRange(c));
            return out;
        });
        expect(r).toEqual([[2, 5], [4, 7]]);
    });
    
    test('skill with what\'s worn: armor skills add to armor (wornArmorBonus), Shields to defense (wornDefenseBonus)', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            for (const kind of ['leather_armor', 'wooden_shield']) g.giveItem(c, g.makeItem(kind));
            g.equipAll(c);
            const base = [g.armorFor(c, 'slashing'), g.defenseOf(c)];   // leather 2 and shield 2; Shields untrained: nothing
            g.trainSkill(c, 'light_armor');
            c.skills.light_armor.xp = 19000;                 // level 20: +2 armor
            g.trainSkill(c, 'shields');
            c.skills.shields.xp = 7000;                      // level 8: +2 defense
            out.push(base, [g.armorFor(c, 'slashing'), g.defenseOf(c)], g.armorSkills(c));
            // Not worn, nothing
            for (const it of g.equipment(c)) delete it.equipped;
            out.push([g.armorFor(c, 'slashing'), g.defenseOf(c)]);
            return out;
        });
        expect(r).toEqual([
            [4, 9], [6, 11], [['light_armor', 2], ['shields', 2], ['light_armor', 2]], [0, 9]
        ]);
    });
    
    test('the hit chance is an S-curve: even at even, about 1.75% a point near it, flattening out', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(),
                e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin');
            Object.assign(g.gameMap.rules, {
                hitChance:'100 / (1 + Math.exp(-0.07 * (accuracy - defense)))', hitMin:5, hitMax:95
            });
            return [-2, 0, 9, 25, 60].map(n => g.hitChance(c, e, {accuracy:20 + n, defense:20, flank:0}));
        });
        expect(r).toEqual([46, 50, 65, 85, 95]);
    });
});

// Skill points (see Skills.spendSkillPoints), on a cleared board, your core alone with no
// skills, skillLevelXp pinned to 10 a level, and the data's skill point rules.
test.describe('skill points', () => {
    test.beforeEach(async ({page}) => {
        await startGame(page);
        await clearBoard(page);
        await setup(page, {
            skillLevelXp:'10', xpToLevel:'Math.ceil(35 * level + 15 * Math.pow(1.35, level - 1))',
            skillPointsPerLevel:'Math.ceil(level / 10)', skillBoughtMax:'3 + Math.ceil(earned / 4)', skillTrainCost:2,
            favoredSkillsByLevel:'base + Math.floor(level / 10)'
        });
    });
    
    test('each level up gives skillPointsPerLevel skill points (of the new level), kept till spent', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [];
            for (let i = 0; i < 10; i++) {
                g.gainXp(c, g.xpRule('xpToLevel', c) - c.xp);
                out.push([c.level, c.skillPoints.available]);
            }
            return out;
        });
        // A point a level to 10, then 2
        expect(r).toEqual([[2, 1], [3, 2], [4, 3], [5, 4], [6, 5], [7, 6], [8, 7], [9, 8], [10, 9], [11, 11]]);
    });
    
    test('a point buys a level of a trained skill, up to skillBoughtMax; training costs skillTrainCost (or its trainCost)', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [],
                problem = plan => g.skillPlanProblem(c, plan);
            c.skillPoints.available = 10;
            g.trainSkill(c, 'clubs');
            c.skills.clubs.xp = 5000;                       // 5 levels earned: 3 + 2 can be bought
            out.push([
                problem({raise:{clubs:5}}), problem({raise:{clubs:6}}),     // the most, and one past it
                problem({raise:{axes:1}}),                                  // untrained
                problem({train:['axes'], raise:{axes:3}}),                  // trained then: 3 with none earned
                problem({train:['axes'], raise:{axes:4}}),
                // trained, innate, npcOnly
                problem({train:['clubs']}), problem({train:['luck']}), problem({train:['bite']}),
                // twice; 11 points
                problem({train:['axes', 'axes']}), problem({raise:{clubs:5}, train:['axes', 'bows', 'slings']}),
                g.planCost({train:['axes', 'bows'], raise:{clubs:3}})
            ]);
            hc.skills.byId.set('bows', {...hc.skills.get('bows'), trainCost:5});
            out.push(g.trainCost('bows'), g.trainCost('axes'));
            // Spent: Axes trained, two levels bought in Clubs
            const done = g.spendSkillPoints(c, {train:['axes'], raise:{clubs:2}});
            out.push(done, c.skillPoints, g.skillLevel(c, 'clubs'), g.isTrained(c, 'axes'));
            out.push(g.spendSkillPoints(c, {raise:{clubs:4}}), c.skillPoints.available);  // past the most: nothing
            return out;
        });
        expect(r).toEqual([
            ['', 'raise', 'raise', '', 'raise', 'train', 'train', 'train', 'train', 'points', 7],
            5, 2,
            true, {available:6, spent:4}, 1 + 5 + 2, true,
            false, 6
        ]);
    });
    
    test('a piece can favor favoredSkillsByLevel skills: one more each 10 levels, picked from those it\'s trained in', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [],
                problem = plan => g.skillPlanProblem(c, plan);
            g.favorSkill(c, 'clubs');
            g.noteFavorBase(c);                               // (favoring one as it's made)
            g.trainSkill(c, 'dodge');
            out.push([c.favorBase, g.favorSlots(c), g.hasChoices(c), problem({favor:['dodge']})]);
            c.level = 10;
            out.push([g.favorSlots(c), g.hasChoices(c), problem({favor:['dodge']}), problem({favor:['axes']}),
                problem({favor:['clubs']}), problem({favor:['luck']}),
                problem({favor:['dodge', 'axes'], train:['axes']}),
                problem({favor:['axes'], train:['axes']})]);
            out.push(g.spendSkillPoints(c, {favor:['dodge']}), g.favoredSkills(c), g.favorSlots(c), g.hasChoices(c));
            return out;
        });
        expect(r).toEqual([
            [1, 0, false, 'favor'],
            [1, true, '', 'favor', 'favor', 'favor', 'favor', 'points'],
            true, ['clubs', 'dodge'], 0, false
        ]);
    });
    
    test('pieces start favoring what they\'re made favoring; enemies spend their level\'s points on their favored skills', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            hc.enemies.byId.set('goblin', {
                ...hc.enemies.get('goblin'), level:6, trained:['clubs'], favored:['dodge', 'bows']
            });
            const e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin'),
                bought = id => e.skills[id]?.bought ?? 0;
            return [e.skillPoints, bought('dodge'), bought('bows'), bought('clubs'), e.favorBase, c.favorBase];
        });
        // Levels 2 to 6: 5 points, in turn on Bows and Dodge (the data's order)
        expect(r).toEqual([{available:0, spent:5}, 2, 3, 0, 2, 0]);
    });
    
    test('skill points and how many a piece favored when made are saved', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            c.skillPoints = {available:3, spent:4};
            c.favorBase = 2;
            g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            const q = g.getPlayerCore();
            return [q.skillPoints, q.favorBase];
        });
        expect(r).toEqual([{available:3, spent:4}, 2]);
    });
    
    test('the sheet spends skill points: train a skill, buy levels with + and −, favor one; Cancel puts them back', async ({page}) => {
        await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            c.skillPoints.available = 4;
            c.level = 10;
            c.favorBase = 0;
            g.trainSkill(c, 'clubs');
        });
        const points = availableRow(page),
            confirm = button(page, CONFIRM),
            state = () => page.evaluate(() => {
                const c = hc.app.game.getPlayerCore();
                const skills = Object.entries(c.skills).map(([id, s]) => [id, [s.bought, s.favored]]);
                return [c.skillPoints.available, Object.fromEntries(skills)];
            });
        // Cancel: nothing spent (one skill to favor, too)
        await page.keyboard.press('Shift+K');
        await expect(points).toContainText(available(4, 0, 1));
        await page.getByRole('button', {name:T('sheet-raise', 'Clubs')}).click();
        await expect(points).toContainText(available(3, 0, 1));
        await button(page, CANCEL).click();
        expect(await state()).toEqual([4, {clubs:[0, false]}]);
        // Axes trained (2), a level of Clubs and one of Axes (1 each); with none left, no more
        // can be bought, nor trained; Clubs, trained already, can't be untrained
        await page.keyboard.press('Shift+K');
        await expect(trainedBox(page, 'Clubs')).toHaveCount(0);
        await expect(skillCell(page, 'clubs', 'trained')).toHaveText(ICONS.ICON_CHECKED);
        await trainedBox(page, 'Axes').check();
        await expect(points).toContainText(available(2, 0, 1));
        const raise = name => page.getByRole('button', {name:T('sheet-raise', name)}),
            lower = name => page.getByRole('button', {name:T('sheet-lower', name)});
        await raise('Clubs').click();
        await raise('Axes').click();
        await expect(points).toContainText(available(0, 0, 1));
        await expect(raise('Clubs')).toHaveClass(/disabled/);
        await expect(trainedBox(page, 'Bows')).toHaveCount(0);
        // − takes a level back; Trained unchecked takes the training back (and its levels)
        await lower('Axes').click();
        await expect(points).toContainText(available(1, 0, 1));
        await expect(lower('Axes')).toHaveClass(/disabled/);
        await raise('Axes').click();
        await trainedBox(page, 'Axes').uncheck();
        await expect(points).toContainText(available(3, 0, 1));
        await expect(raise('Axes')).toBeHidden();
        // Then trained again, a level bought, and favored
        await trainedBox(page, 'Axes').check();
        await raise('Axes').click();
        await favoredBox(page, 'Axes').check();
        await expect(points).toContainText(available(0, 0, 0));
        await expect(favoredBox(page, 'Clubs')).toHaveCount(0);
        await confirm.click();
        expect(await state()).toEqual([0, {clubs:[1, false], axes:[1, true]}]);
    });
});
