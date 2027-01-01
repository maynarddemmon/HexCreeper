// Shared helpers for driving the game from tests.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {test, expect} from '@playwright/test';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    PORT = 8766,
    BASE_URL = 'http://localhost:' + PORT;

// ---- What the code and data say, for tests to go by rather than numbers of their own ----
const JSON5 = createRequire(import.meta.url)('../lib/json5.min.js'),
    source = file => fs.readFileSync(path.join(ROOT, 'js/hc', file), 'utf8');

/*  The rules and data entries the tests are written against (see test-rules.json5 and
    test-data.json5), in place of the data's: the game the tests play has them (see
    startGame). */
export const TEST_RULES = JSON5.parse(fs.readFileSync(path.join(ROOT, 'tests/test-rules.json5'), 'utf8')),
    TEST_DATA = JSON5.parse(fs.readFileSync(path.join(ROOT, 'tests/test-data.json5'), 'utf8'));

/*  A data file's tables as the tests have them: TEST_DATA's entries in place of its own,
    and in rules.json5, TEST_RULES in place of its rules; and pits and sinkholes holes, as
    they were, not hollows (no depth: see Terrain.makeHole), and boulders and rubble walls,
    not columns (no height: see Terrain.makeWall), so the tests don't move with them. (A
    test of hollows or columns gives a depth or a height.) */
const asTested = (file, data) => {
    for (const [table, entries] of Object.entries(TEST_DATA)) {
        if (data[table]) Object.assign(data[table], structuredClone(entries));
    }
    if (file === 'rules.json5') data.rules = {...data.rules, ...TEST_RULES};
    if (file === 'environs.json5') {
        for (const s of Object.values(data.surfaces ?? {})) delete s.depth;
        for (const s of Object.values(data.solids ?? {})) delete s.height;
    }
    return data;
};

/*  Maps the tests play that no game's played on any more (Maynard, 1-1: hidden), as they were
    in init.json5's list, after the village: their files are in data/gamemap still. Most of
    the tests are on the endless one. */
const TEST_MAPS = [
    {id:'endless', origin:true, name:'Endless Play', description:'No end to it. See how long you last.'},
    {id:'open_ground', origin:true, name:'Open Ground', description:'Wide open country with nowhere to hide, and the enemy comes often.'},
    {id:'warrens', origin:true, name:'The Warrens', description:'Small chambers joined by narrow doors. You won\'t see much coming.'},
    {id:'hedge_maze', origin:true, name:'Hedge Maze', description:'A maze of hedges.'}
];

// The data files as the tests have them, as served (see startGame)
const AS_TESTED = new Map();

/*  A data file (in data/), parsed, as the game the tests play has it (see asTested), or
    with real, as it is. */
export const readData = (file, {real = false} = {}) => {
    const data = JSON5.parse(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8'));
    return real ? data : asTested(file, data);
};

/*  The save format's version (Persistence.js), for tests that make save records. */
export const SAVE_VERSION = Number(source('model/Persistence.js').match(/SAVE_FORMAT_VERSION = (\d+)/)[1]);

/*  The UI's text (i18n/en-US.js): T(key, ...args) is what myt.I18N.get gives for it,
    each $n replaced by the nth arg, so tests find text as the game words it. */
const DICTIONARY = (() => {
    const dict = {};
    new Function('myt', fs.readFileSync(path.join(ROOT, 'i18n/en-US.js'), 'utf8'))(
        {I18N:{setDictionary:d => Object.assign(dict, d)}}
    );
    return dict;
})();
export const T = (key, ...args) => {
    if (!(key in DICTIONARY)) throw new Error('No such i18n key: ' + key);
    return DICTIONARY[key].replace(/\$(\d+)/g, (m, i) => i < args.length ? String(args[i]) : m);
};

/*  The icons hc.js names (ICON_CHECKED, ICON_UNCHECKED, ICON_CANCEL...), as it has them, and
    the dialogs' buttons' labels made with them: Start and Confirm (✓), Cancel (✗), Close (X). */
export const ICONS = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'js/hc/hc.js'), 'utf8')
    .matchAll(/\b(ICON_[A-Z_]+):'([^'\\]*)'/g)].map(m => [m[1], m[2]]));
export const START = ICONS.ICON_CHECKED + ' ' + T('btn-start'),
    CONFIRM = ICONS.ICON_CHECKED + ' ' + T('btn-confirm'),
    CANCEL = ICONS.ICON_UNCHECKED + ' ' + T('btn-cancel'),
    CLOSE = ICONS.ICON_CANCEL + ' ' + T('btn-close');

/*  A 32-bit hash of a string (FNV-1a, as hc.hashString). */
const hashString = str => {
    let h = 0x811C9DC5;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
    return h >>> 0;
};

/*  Loads the game and waits until it is ready to play. Returns an object that collects page
    errors, console warnings and console errors for the rest of the test.
    
    The help that opens on a first visit is skipped unless skipHelp is false. Your
    character is TEST_CHARACTER (as if you'd created it last time: see waitForGame).
    Requests to other origins (e.g. the Font Awesome CDN
    used by myt) are answered with an empty response so the tests never depend on the
    network. The game starts on the endless map (see TEST_MAPS) whatever init.json5's
    defaultMap is, so the tests don't change with it; and the maps are flat (no relief) unless
    realData.
    The board's terrain is drawn only for tests tagged @webgl (those that look at it:
    Maynard, 12-21), or with webgl: it's drawn with WebGL, which is slow without a graphics
    card. For the rest there's none, though the pointer finds the cells as ever. */
// (With autoEat, your pieces eat and drink by themselves as they do by default: see
// AutoEat.js; else never, so nothing's eaten that a test doesn't say)
export const startGame = async (page, {autoEat = false, skipHelp = true, realData = false, quickStart = true, animate = false, webgl = test.info().tags.includes('@webgl')} = {}) => {
    const problems = {pageErrors:[], warnings:[], errors:[]};
    page.on('pageerror', err => problems.pageErrors.push(err.message));
    page.on('console', msg => {
        const type = msg.type();
        if (type === 'warning') problems.warnings.push(msg.text());
        if (type === 'error') problems.errors.push(msg.text());
    });
    
    await page.route(url => url.origin !== BASE_URL, route => route.fulfill({status:200, body:''}));
    // (No quests, and nobody with something to say, unless realData: see Quests.js and
    // Talks.js. The tests of them define their own, and the rest have nothing reached, said
    // or given by them.)
    await page.route('**/data/init.json5', route => {
        const key = realData ? 'init.json5:real' : 'init.json5';
        if (!AS_TESTED.has(key)) {
            const index = readData('init.json5', {real:true}), [home, ...rest] = index.maps;
            Object.assign(index, {defaultMap:'endless', maps:[home, ...TEST_MAPS, ...rest]}, realData ? {} : {quests:[], people:[]});
            AS_TESTED.set(key, JSON.stringify(index));
        }
        route.fulfill({status:200, contentType:'application/json5', body:AS_TESTED.get(key)});
    });
    // The rules and data the tests are written against (see asTested), unless realData.
    // (init.json5 is the route above's; map files aren't these.)
    if (!realData) {
        await page.route('**/data/*.json5', route => {
            const file = new URL(route.request().url()).pathname.split('/').pop();
            if (file === 'init.json5' || !fs.existsSync(path.join(ROOT, 'data', file))) return route.fallback();
            // (Made once a worker: the files don't change while the tests run.)
            if (!AS_TESTED.has(file)) {
                AS_TESTED.set(file, JSON.stringify(asTested(file, readData(file, {real:true}))));
            }
            route.fulfill({status:200, contentType:'application/json5', body:AS_TESTED.get(file)});
        });
        // The maps as the tests have them: flat, with no relief (see the tile generators'
        // reliefAt), so the tests don't move with it. (A test of relief gives it. A test
        // that serves a map file of its own routes it after this, so its route comes first.)
        await page.route('**/data/gamemap/*.json5', route => {
            const file = 'gamemap/' + new URL(route.request().url()).pathname.split('/').pop();
            if (!fs.existsSync(path.join(ROOT, 'data', file))) return route.fallback();
            if (!AS_TESTED.has(file)) {
                const map = readData(file, {real:true});
                if (map.tileGenerator) {
                    delete map.tileGenerator.reliefHeight;
                    delete map.tileGenerator.reliefRoughness;
                }
                // (There are no quests for a gate to follow: see Bound.js; portcullis.spec.mjs)
                if (map.fixtures) map.fixtures = map.fixtures.filter(f => !f.follows);
                AS_TESTED.set(file, JSON.stringify(map));
            }
            route.fulfill({status:200, contentType:'application/json5', body:AS_TESTED.get(file)});
        });
    }
    // Math.random seeded from the test's title (mulberry32, as hc.makeRng), so every run of
    // a test plays the same: waves, the AI, decay, item counts... A test that fails, fails
    // every time. (A reload starts the sequence again.)
    await page.addInitScript(seed => {
        let a = seed >>> 0;
        Math.random = () => {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }, hashString(test.info().titlePath.join(' > ')));
    // Without WebGL2 (as for a browser without it), so no terrain's drawn, unless webgl
    if (!webgl) {
        await page.addInitScript(() => {
            const {getContext} = HTMLCanvasElement.prototype;
            HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
                return kind === 'webgl2' ? null : getContext.call(this, kind, ...args);
            };
        });
    }
    if (skipHelp) await page.addInitScript(() => {localStorage.setItem('hc.helpSeen', 'true');});
    // Straight into the game, without the map's brief or creating TEST_CHARACTER (see App's
    // quickStart), unless the test is of those.
    if (quickStart) await page.addInitScript(() => {localStorage.setItem('hc.quickStart', 'true');});
    await page.addInitScript(ch => {
        if (!localStorage.getItem('hc.character')) localStorage.setItem('hc.character', JSON.stringify(ch));
    }, TEST_CHARACTER);
    
    await page.goto('/index.html');
    await waitForGame(page);
    if (!animate) await noAnimation(page);
    if (!autoEat) await page.evaluate(() => {Object.assign(hc.cfg.AUTO_EAT, {eat:0, drink:0});});
    return problems;
};

/*  The character tests play: a human urchin (its one background, as the tests' character
    block has it: see test-data.json5), its stats the pair's baseline (the human's
    base ones with the urchin's statsAdj: see Characters.baselineStats), with its creation
    points (the creationPoints rule, as the tests have it) in int and cha, which no rule uses yet, and
    Polearms trained and favored. All from the
    data, so it can always be created. Tests that depend on its stats read them from the
    game. */
export const TEST_CHARACTER = (() => {
    const STATS = source('hc.js').match(/STATS = \[([^\]]*)\]/)[1].match(/[a-z]+/g),
        entities = readData('entities.json5'),
        lineage = (table, id) => {
            const e = table[id];
            const parent = e.extends && lineage(table, e.extends);
            return parent ? {...parent, ...e, stats:{...parent.stats, ...e.stats}} : e;
        },
        species = lineage(entities.species, 'human'),
        // (What it adds to each stat's base: the middle of a statsAdj's three, or a number)
        adj = Object.fromEntries(Object.entries(lineage(entities.backgrounds, 'urchin').statsAdj ?? {})
            .map(([s, v]) => [s, Array.isArray(v) ? v[1] : v])),
        range = s => {
            const r = species.stats?.[s] ?? [3, 10, 18];
            return {min:r[0], typical:r.length === 3 ? r[1] : Math.round((r[0] + r[1]) / 2), max:r.at(-1)};
        },
        rule = id => TEST_RULES[id],
        stats = Object.fromEntries(STATS.map(s => {
            const {min, typical, max} = range(s);
            return [s, Math.min(max, Math.max(min, typical + (adj[s] ?? 0)))];
        }));
    // The creation points, a point at a time, on int then cha, as far as creation allows.
    for (let left = rule('creationPoints'), i = 0; left > 0 && i < 100; i++) {
        const s = ['int', 'cha'][i % 2], {typical, max} = range(s);
        if (stats[s] < Math.min(max, typical + rule('creationPosAdj'))) {
            stats[s]++;
            left--;
        }
    }
    // (Polearms: a skill no background of hers trains, in the tests' data or the game's.)
    return {
        name:'Tess', description:'', species:'human', backgrounds:['urchin'], stats, train:'polearms', favor:'polearms'
    };
})();

/*  Waits until the App exists and its game has started. Without a save, the game starts
    from the map brief, so its Start button is clicked when it shows, and then your
    character is created: the last you made (TEST_CHARACTER, from startGame), confirmed. */
/*  The character sheet (Maynard, 12-18: its Character, Skills and Inventory, a tab each)
    at tab ('character', 'skills' or 'inventory'): its tab, selected, there while the sheet
    shows it (toBeVisible), not otherwise (toBeHidden). */
export const sheetTab = (page, tab) => page.locator(`.hc-Btn.tab.at[data-tab="${tab}"]`).filter({visible:true});

/*  The character sheet's tab ('character', 'skills' or 'inventory'), to click, selected or
    not; and its title (Maynard, 12-18: the piece's name). */
export const tabBtn = (page, tab) => page.getByRole('tab', {name:T('tab-' + tab), exact:true}).filter({visible:true});
export const sheetTitle = page => page.evaluate(() => {
    let v = document.querySelector('.hc-rag')?.model;
    while (v && !v.isA?.(hc.CharacterSheet)) v = v.parent;
    return v?.getPanelView().getTitleView().getIDE().textContent ?? null;
});

/*  The Inventory (I; Maynard, 12-16: the Ragdoll, see Ragdoll.js; 12-18, the character
    sheet's page): the thing id's row in its lists; its card's button for action, shown
    once it's selected (see pick); and pick(page, id) selects it, wherever it is (see
    Ragdoll's select: yours, what it's in opened; or on a hex round the piece, that hex
    selected), the Inventory open. */
export const invRow = (page, id) => page.locator(`.hc-rag-lrow[data-item="${id}"]`);
// (A verb's too, by its name: Eat, Drink, Pour…; Maynard, 12-19)
export const invBtn = (page, id, action) =>
    page.locator(`.hc-rag-card[data-card="${id}"] :is([data-act="${action}"], [data-act="verb"][data-verb="${action}"])`);
export const pick = (page, id) => page.evaluate(id => {
    const v = document.querySelector('.hc-rag')?.model;
    if (!v?.select(id)) throw new Error('Nothing to select in the Inventory: ' + id);
}, id);

/*  The Inventory's verbs (Maynard, 12-19: what's done with one thing to another, see
    Ragdoll.js, _renderSay, and Verbs.js): a card's button to begin verb (the card of
    what's selected of yours, area 'item', or on the hex, 'hex-item': Maynard, 12-19,
    opened under its row, in its list's area); the Action column's
    button on the thing key names (an item's id, or 'cell:x,y'), to choose it as the end
    that's lacking; the sentence over it all; and a hex of the doll's (dir: -1, the piece's
    own). */
export const verbBtn = (page, verb, area = 'item', role = null) =>
    page.locator(`.hc-rag-card[data-side="${{item:'a', 'hex-item':'b'}[area]}"]` +
        ` [data-act="verb"][data-verb="${verb}"]${role ? `[data-role="${role}"]` : ''}`);
// (Put…, Maynard, 12-19, on the card of the thing id: what Move… was)
export const putBtn = (page, id) => page.locator(`.hc-rag-card[data-card="${id}"] [data-verb="put"][data-role="src"]`);
export const endBtn = (page, key) => page.locator(`.hc-rag-abtn[data-end="${typeof key === 'number' ? 'item:' + key : key}"]`);
// (Pointed at once the sentence over them is done sliding open: they move down as it does, out
// from under the pointer)
export const pointAtEnd = async (page, key) => {
    await expect(page.locator('.hc-rag.sliding')).toHaveCount(0);
    await endBtn(page, key).hover();
};
// (Something being dragged, moved over what `to` locates, its middle, or dx px from its left: again
// while it moves, as a list scrolls itself under what's dragged by its edge)
export const dragOver = async (page, to, dx = null) => {
    const spot = async () => {
        const b = await to.boundingBox();
        return [b.x + (dx ?? b.width / 2), b.y + b.height / 2];
    };
    await expect(async () => {
        const at = await spot();
        await page.mouse.move(...at, {steps:6});
        expect((await spot()).map(Math.round)).toEqual(at.map(Math.round));
    }).toPass();
};
export const said = page => page.locator('.hc-rag-sent');
// (Its words, with how much as typed in its field, Maynard, 12-20, in its place: to poll)
export const saidText = page => said(page).evaluate(el => {
    const copy = el.querySelector('.hc-rag-words').cloneNode(true);
    for (const input of copy.querySelectorAll('input')) input.replaceWith(el.querySelector(`[data-say="${input.dataset.say}"]`).value);
    return copy.textContent;
});
// (Nothing being done: the sentence hidden, Maynard, 12-19; and At once, a preference)
// (Closed, and done sliding shut, so what's under it is where it stays: see Ragdoll's _showSay)
export const sayClosed = async page => {
    await expect(page.locator('.hc-rag-say.on')).toHaveCount(0);
    await expect(page.locator('.hc-rag.sliding')).toHaveCount(0);
};
// (How much to pour asked, Maynard, 12-30: all of it, Enter in its field, focused)
export const pourAll = async page => {
    await expect(page.locator('[data-say="ml"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await sayClosed(page);
};
export const atOnce = (page, on) => page.evaluate(on => hc.settings.set('actAtOnce', on), on);
export const hexBtn = (page, dir) => page.locator(`[data-hex="${dir}"]`);

/*  The name the data gives an entry of one of its tables: readName('items.json5', 'items',
    'dagger'). */
export const readName = (file, table, id) => readData(file)[table][id].name;

/*  The tests put down more of your pieces with playerPlace(x, y, parent), once the game's own
    Place (gone since 12-26), but for the gold: a piece of your core's species and backgrounds
    on an empty cell next to parent, linked to it, with its HP full and no action points.
    Returns whether it could. */
const withPlace = page => page.evaluate(() => {
    hc.Game.prototype.playerPlace = function(x, y, parent) {
        const core = this.getPlayerCore();
        return !this.over && parent?.owner === 'player' && this.adjacent(parent, {x, y}) && this.isOpen(x, y) &&
            !this.pieceAt(x, y) && (!core || this.roomFor(core, x, y)) && this.doAction(parent, true, false, () => {
            const p = this.addPiece('core', 'player', x, y, parent.id);
            if (core) this.giveProfile(p, undefined, core.species, core.backgrounds);
            this.recomputeRanks();
            this.setHp(p, Infinity);
            this.fx(x, y, 'placed', '--place-ink', {spawn:true});
            // (Put through a bridge into another map: the maps bridged to it are in play now)
            if (p.mapId !== parent.mapId) this.makeBridged();
            this.landOnFixtures([p]);
            this.piecesMoved();
        });
    };
});

/*  What's said in the game's own conversations is the data's to change, so its tests go by
    where a thing said leads, not by its words. In the page: ways(id), all your character can
    say to person id (see Talks.js), each by what it does ('hire', 'persuade', 'part'), what it
    opens ('shop', 'work'), the skill it's a check of, or else the node it leads to, or 'close'
    for one that only ends it; wayTo(id, way), that one, as talkView gives it; sayTo(id, way),
    it's said (what playerSay returns); lastSaid(id), the last thing said in that
    conversation; and talkTill(id, done), your character talks with them, saying at random
    what there is to say, and coming back to them once it's closed, till done() holds: whether
    it came to. (So a test of where a conversation goes needn't know the way there.) */
const withTalk = page => page.evaluate(() => {
    const game = () => hc.app.game,
        options = id => {
            const {exits} = hc.personae.get(id).nodes.get(game().talks[id].node);
            return game().talkView(game().getPlayerCore(), game().personaPiece(id)).options.map(o => {
                const {do:does, open, check, to} = exits[o.index];
                return {...o, way:does ?? open ?? check?.skill ?? to ?? 'close'};
            });
        };
    Object.assign(window, {
        ways:id => options(id).map(o => o.way),
        wayTo:(id, way) => options(id).find(o => o.way === way),
        sayTo:(id, way) => game().playerSay(game().getPlayerCore(), game().personaPiece(id), window.wayTo(id, way).index),
        lastSaid:id => game().talks[id].transcript.at(-1).text,
        talkTill:(id, done, goes = 300) => {
            const g = game(), c = g.getPlayerCore(), q = g.personaPiece(id);
            let open = false;
            for (; goes > 0 && !done(); goes--) {
                if (open) {
                    const can = options(id).filter(o => o.why === null);
                    open = can.length > 0 && !g.playerSay(c, q, can[Math.floor(Math.random() * can.length)].index).close;
                } else {
                    open = !!g.playerTalk(c, q);
                }
            }
            return done();
        }
    });
});

/*  The button for what your character can say to person id that goes that way (see withTalk),
    in the conversation that's open. */
export const sayBtn = async (page, id, way) =>
    page.locator(`[data-say="${await page.evaluate(([id, way]) => window.wayTo(id, way).index, [id, way])}"]`).filter({visible:true});

export const waitForGame = async page => {
    const isReady = () => window.hc?.app?.ready && window.hc.app.game.getPlayerCore() != null,
        start = button(page, START),
        confirm = button(page, CONFIRM);
    let stuck = 0;
    while (!await page.evaluate(isReady)) {
        if (await start.count()) await start.click();
        if (await confirm.count()) {
            // (Disabled: the character isn't one creation allows, as the data is now.)
            if (await confirm.evaluate(b => b.classList.contains('disabled'))) {
                if (++stuck > 40) throw new Error('TEST_CHARACTER can\'t be created with the data as it is: see helpers.mjs');
            } else {
                await confirm.click();
            }
        }
        // (Till it's ready, or 50 ms, to look for the buttons again.)
        await page.waitForFunction(isReady, null, {polling:'raf', timeout:50}).catch(() => {});
    }
    await withPlace(page);
    await withTalk(page);
};

/*  No animation, and what's left of it (a beat a turn for Go to, Explore, Rest and
    formations: see AutoPilot) as quick as can be: startGame does this unless animate. */
export const noAnimation = page => page.evaluate(() => {
    hc.cfg.ANIM.on = false;
    hc.cfg.ANIM.speed = 100000;
});

/*  How the camera frames cells, [[x, y]...], once its pan (and zoom) is done (it waits
    for that): how far (px) the box round the pieces on them (half a hex round each center)
    is in from the follow margin on each side (left, right, top, bottom: negative if past
    it), and how far the camera's center is from the middle of the cells (off, in hexes). */
export const framing = async (page, cells) => {
    await expect.poll(() => page.evaluate(() => {
        const V = hc.view, [x, y, size] = V.camTarget();
        return x === V.cam.x && y === V.cam.y && size === V.cam.size;
    })).toBe(true);
    return page.evaluate(cells => {
        const V = hc.view, {x:cx, y:cy, size} = V.cam,
            world = cells.map(([x, y]) => hc.hex.center(x, y)),
            screen = world.map(([x, y]) => [(x - cx) * size + V.W / 2, (y - cy) * size + V.H / 2]),
            xs = screen.map(p => p[0]), ys = screen.map(p => p[1]),
            mx = V.followMargin(V.W), my = V.followMargin(V.H),
            mid = [0, 1].map(i => (Math.min(...world.map(p => p[i])) + Math.max(...world.map(p => p[i]))) / 2);
        return {
            left:Math.min(...xs) - size / 2 - mx, right:V.W - mx - (Math.max(...xs) + size / 2),
            top:Math.min(...ys) - size / 2 - my, bottom:V.H - my - (Math.max(...ys) + size / 2),
            off:Math.hypot(mid[0] - cx, mid[1] - cy)
        };
    }, cells);
};

/*  Clears the board for a rules test: no enemies, no terrain, and no waves, so a test can
    place exactly what it needs. Combat is made sure, so rules tests don't depend on the
    dice (see Combat.js; combat.spec tests the rolls): every attack hits and does 1 damage,
    a piece of yours has 2 HP and a creeper (an enemy without a name) 1. And every
    piece acts once a turn: a pool of 1 action point, all of it back each turn, and no
    initiative. Your pieces start with theirs, and so does every enemy added, so it acts
    in the enemies' next turn; a new piece of yours still starts with none. */
/*  The board drawn as it was before 12-11 (Maynard made the camera twice as high and cut
    off just under it, CAMERA 2 and CUT 0.85: see hc.cfg.PERSPECTIVE): the camera a view's
    diagonal over the focus, the board cut off a fifth of the way up to it. For the tests of
    how perspective draws (what's high leaning out, cut faces, shadows as long as what's
    drawn), so what they test shows at the heights they put things. */
export const steepPerspective = page => page.evaluate(() => Object.assign(hc.cfg.PERSPECTIVE, {CAMERA:1, CUT:0.2}));

/*  Your pieces don't come along after their leaders by themselves (see Follow.js). */
export const stayPut = page => page.evaluate(() => {hc.app.game.followLeaders = () => false;});

export const clearBoard = page => page.evaluate(() => {
    const g = hc.app.game,
        sure = (table, id, hp) => table.byId.set(id, {...table.get(id), damage:{bludgeoning:[1, 1]}, penetration:0, armor:0, hp});
    for (const e of g.piecesOf('enemy')) g.removePiece(e);
    g.gameMap.terrain.clear();
    g.gameMap.fixtures.clear();
    g.gameMap.ground.clear();
    g.gameMap.spawnGenerator.spawnWave = () => {};
    g.gameMap.rules.hitMin = g.gameMap.rules.hitMax = 100;
    g.gameMap.rules.damageBonus = g.gameMap.rules.penetrationBonus = '0';
    g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '1';
    g.gameMap.rules.apInitiative = '0';
    sure(hc.enemies, 'creeper', 1);
    // (Yours have no profile of their own to make sure: see Characters.giveProfile.)
    const giveProfile = g.giveProfile;
    g.giveProfile = function(p, ...args) {
        giveProfile.call(this, p, ...args);
        if (p.owner === 'player') {
            Object.assign(p, {damage:{bludgeoning:[1, 1]}, penetration:0, armor:0, fixedHp:2});
            g.fixMaxHp(p, 2);
        }
    };
    for (const p of g.piecesOf('player')) {
        g.giveProfile(p);
        p.ap = g.apMax(p);
    }
    const addPiece = g.addPiece;
    g.addPiece = function(...args) {
        const p = addPiece.apply(this, args);
        if (p.owner === 'enemy') p.ap = this.apMax(p);
        return p;
    };
});

/*  Gives the map being played these attrs for its components ({tile, spawn, ai}: its tile
    and spawn generators and its enemy AI), on top of its own, so a new game in it (or a
    reset) has them, and gives the game's components them now. */
export const setComponentAttrs = (page, {tile = {}, spawn = {}, ai = {}}) => page.evaluate(([tile, spawn, ai]) => {
    const g = hc.app.game,
        m = g.mapDef ?? hc.Game.NO_MAP,
        add = (config, attrs) => ({type:config.type, attrs:{...config.attrs, ...attrs}});
    g.mapDef = {...m, tileGenerator:add(m.tileGenerator, tile), spawnGenerator:add(m.spawnGenerator, spawn), enemyAI:add(m.enemyAI, ai)};
    Object.assign(g.gameMap.tileGenerator.attrs, tile);
    Object.assign(g.gameMap.spawnGenerator.attrs, spawn);
    Object.assign(g.gameMap.enemyAI.attrs, ai);
}, [tile, spawn, ai]);

/*  Puts terrain at (x, y), made as the game makes it (see Terrain.makeWall): what is 'wall'
    (id a solid), 'hole' or 'ground' (id a surface), with props on top. Returns its record. */
export const putTerrain = (page, x, y, what, id, props = {}) => page.evaluate(([x, y, what, id, props]) => {
    const g = hc.app.game,
        make = {wall:g.makeWall, hole:g.makeHole, ground:g.makeGround}[what],
        t = {...make.call(g, x, y, id), ...props};
    g.gameMap.terrain.set(g.key(x, y), t);
    return t;
}, [x, y, what, id, props]);

/*  Puts a fixture (a heal, a harm or a feature) of kind subtype at (x, y), made as the game makes
    them (Game.makeFixture), already revealed, with its magnitude shown, and props on top.
    Returns it. */
export const putFixture = (page, x, y, subtype, props = {}) => page.evaluate(([x, y, subtype, props]) => {
    const g = hc.app.game,
        f = {...g.makeFixture(x, y, subtype), revealedAt:g.turn, shown:true, ...props};
    g.gameMap.fixtures.set(g.key(x, y), f);
    return f;
}, [x, y, subtype, props]);

/*  Where a cell's center is on the page, for clicking it. */
export const cellOnPage = (page, x, y) => page.evaluate(([x, y]) => {
    const r = hc.view.canvas.getBoundingClientRect(),
        [sx, sy] = hc.view.cellCenter(x, y);
    return [r.left + sx, r.top + sy];
}, [x, y]);

/*  Once the camera's still, any pan done (it follows a piece a little after it's got there):
    before cellOnPage for a click, or where the cell was may be another by then. */
export const cameraStill = page => page.waitForFunction(() => {
    const [x, y, size] = hc.view.camTarget(), {cam} = hc.view;
    return cam.x === x && cam.y === y && cam.size === size;
});

/*  A visible button by its exact text. */
export const button = (page, text) => page.getByRole('button', {name:text, exact:true}).filter({visible:true});

/*  Starts the game a map's brief is for: Start, then your character confirmed as it
    comes (the last you made: see waitForGame). */
export const pressStart = async page => {
    await button(page, START).click();
    await button(page, CONFIRM).click();
};

// An item of the selected piece's menu, while it's open.
// (By its label, with or without its key after it: "Jump (J)")
export const menuItem = (page, text) => page.getByRole('menuitem', {
    name:new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '( \\(⇧?[A-Z]\\))?$')
}).filter({visible:true});

// Opens the selected piece's menu, by clicking the piece again.
export const openMenu = async page => {
    const [x, y] = await page.evaluate(() => {
        const s = hc.app.game.getSelected();
        return [s.x, s.y];
    });
    await page.mouse.click(...await cellOnPage(page, x, y));
};
