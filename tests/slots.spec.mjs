import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

test('a piece\'s slots are its species\', with its backgrounds\' slotsAdj; equipped items take none', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        c.backgrounds = [];
        out.base = [g.slotsOf(c), g.inventoryLimits(c).capacity];
        // (Traits: what they adjust, as the data has it, their attrs: see Traits.js)
        hc.backgrounds.byId.set('packrat', {...hc.backgrounds.get(hc.backgrounds.list()[0].id), id:'packrat', attrs:{slotsAdj:3}});
        hc.backgrounds.byId.set('light', {...hc.backgrounds.get(hc.backgrounds.list()[0].id), id:'light', attrs:{slotsAdj:-20}});
        c.backgrounds = [{id:'packrat', picked:true}];
        out.more = g.slotsOf(c);
        c.backgrounds.push({id:'light', picked:true});
        out.none = g.slotsOf(c);           // (not below 0)
        c.backgrounds = [];
        c.inventory.items = [];
        const sword = g.makeItem('short_sword');
        g.addItem(c, sword, true);
        out.carried = g.inventoryTotals(c).capacity;
        g._equipIn(c, sword, 'weapon');
        out.equipped = g.inventoryTotals(c).capacity;
        return out;
    });
    expect(r).toEqual({base:[8, 8], more:11, none:0, carried:1, equipped:0});
});

test('the data: urchins and thieves carry a stack more, farmhands and hermits one less', async () => {
    const {backgrounds} = readData('entities.json5', {real:true});
    expect(['urchin', 'thief', 'farmhand', 'hermit'].map(id => backgrounds[id].slotsAdj)).toEqual([1, 1, -1, -1]);
});
