import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {startGame, BASE_URL} from './helpers.mjs';

/*  Game is made of its own methods and those of the modules it includes (see Game.js:
    include). Two of them with a method of the same name would be one method, whichever
    was included last, with nothing said: so none may. (A module that's meant to change
    another's method would be listed here, with why.) */
const MEANT = {};

test('no method of Game\'s is defined twice, in it or in any of the modules it\'s made of', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const owners = new Map(), seen = new Set(),
            add = m => {
                if (seen.has(m)) return;
                seen.add(m);
                for (const inc of m.__inc__ ?? []) add(inc);
                // (A module's own methods: a Map of name to function: see JS.Class)
                for (const name of m.__fns__?.keys() ?? []) owners.set(name, [...owners.get(name) ?? [], m.__displayName]);
            };
        add(hc.Game);
        return {
            modules:seen.size,
            methods:owners.size,
            twice:Object.fromEntries([...owners].filter(([, list]) => list.length > 1))
        };
    });
    // (Game, Kernel and Game's 27 modules: if this changes, it's a module added or taken out)
    expect(r.modules).toBeGreaterThan(20);
    expect(r.methods).toBeGreaterThan(700);
    expect(r.twice).toEqual(MEANT);
});

/*  The manifest says what each file needs first. One that's left out usually does no harm, as
    hc.js is asked for first and mostly comes first; but when it doesn't, the game never starts
    (12-24: Schedule.js, Verbs.js and Heat.js asked for nothing). */
test('every file in the manifest is loaded after hc.js, by what it asks for or what that does; and what each asks for is there', () => {
    const text = readFileSync(new URL('../js/hc/manifest.js', import.meta.url), 'utf8'),
        names = s => [...(s ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]),
        files = [...text.matchAll(/file\((.*?)\)\s*\.provides\((.*?)\)(?:\s*\.requires\((.*?)\))?\s*;/gs)]
            .map(([, file, gives, needs]) => ({file, gives:names(gives), needs:names(needs)})),
        from = new Map(files.flatMap(f => f.gives.map(id => [id, f]))),
        reach = (f, seen = new Set()) => {
            for (const g of f.needs.map(id => from.get(id))) if (g && !seen.has(g)) reach(g, seen.add(g));
            return seen;
        },
        hc = from.get('hc');
    expect(files.length).toBeGreaterThan(100);
    expect(files.length).toBe([...text.matchAll(/\bfile\(/g)].length);
    expect(files.flatMap(f => f.needs.filter(id => !from.has(id)))).toEqual([]);
    expect(files.filter(f => f !== hc && !reach(f).has(hc)).map(f => f.file)).toEqual([expect.stringContaining('json5.min.js')]);
});

test('the game starts though hc.js is slow to come', async ({page}) => {
    await page.route(/\/js\/hc\/hc\.js/, async route => {
        await new Promise(done => setTimeout(done, 1500));
        await route.continue();
    });
    await page.goto(BASE_URL);
    await page.waitForFunction(() => !!window.hc?.app?.game, null, {timeout:15000});
});
