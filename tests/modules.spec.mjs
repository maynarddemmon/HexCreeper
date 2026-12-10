import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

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
