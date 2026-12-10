import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

// Parts, {id:n}, and their arithmetic (see js/hc/model/Parts.js).

test('parts add up, share, scale, split and prune one way: in their own order, a trace left gone', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const {Parts} = hc, mix = {water:300, oil:100, salt:0},
            split = {water:300, oil:100, blood:3e-7},
            taken = Parts.split(split, 0.25),
            only = {water:300, dirt:50},
            takenOnly = Parts.split(only, 0.5, Parts.TRACE, id => id !== 'dirt'),
            pruned = Parts.prune({water:2, oil:1e-7, salt:0, tar:-1}),
            minus = {water:10, oil:4};
        Parts.subtract(minus, {water:2.5, oil:4});
        return {
            total:[Parts.total(mix), Parts.total(null), Parts.total(mix, id => id !== 'oil')],
            shares:[Parts.shares(mix), Parts.shares({}), Parts.shares({water:0})],
            scale:Parts.scale({water:0.75, oil:0.25}, 200),
            add:Object.entries(Parts.add({water:1, oil:2}, {blood:3, water:4})),
            mix,
            split:[taken, split],
            only:[takenOnly, only],
            pruned, minus,
            present:[Parts.present(mix), Parts.present(mix, 150)],
            main:[Parts.main(mix), Parts.main({oil:5, water:5}), Parts.main({}), Parts.main(undefined)]
        };
    });
    expect(r).toEqual({
        total:[400, 0, 300],
        shares:[{water:0.75, oil:0.25, salt:0}, {}, {}],
        scale:{water:150, oil:50},
        // (A new one: the first's in its order, then the second's it hadn't)
        add:[['water', 5], ['oil', 2], ['blood', 3]],
        mix:{water:300, oil:100, salt:0},
        // (A quarter of each taken; blood, below a trace, gone from what's left)
        split:[{water:75, oil:25, blood:7.5e-8}, {water:225, oil:75}],
        only:[{water:150}, {water:150, dirt:50}],
        pruned:{water:2},
        minus:{water:7.5, oil:0},
        present:[['water', 'oil'], ['water']],
        // (Of as much of each, the first)
        main:['water', 'oil', null, null]
    });
});
