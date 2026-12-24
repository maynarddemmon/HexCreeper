/*  Signposts (Maynard, 12-24): a pole with signs on it, each sticking out one of twelve ways, at
    a height and in a color of its own, what they say shown when it's pointed at. See
    js/hc/model/Signs.js. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cameraStill, cellOnPage} from './helpers.mjs';

/* global post, drawn */ // (the page's: see beforeEach, and the last test)

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        // (A signpost with these on it, as a map's file gives them)
        window.post = (x, y, signs) => {
            const f = Object.assign(g.makeFixture(x, y, 'signpost'), {revealedAt:0}, signs ? {signs:hc.signs.parse(signs)} : {});
            g.gameMap.fixtures.set(g.key(x, y), f);
            return f;
        };
    });
});

test('a sign: white, 2 m up and pointing north-east if it doesn\'t say; twelve ways, 30 degrees apart; what makes no sense is refused, what\'s too long cut', async ({page}) => {
    const r = await page.evaluate(() => {
        const {parse, ORIENTATIONS, wayOf} = hc.signs, why = [], bad = s => parse([s], w => why.push(w)) === null;
        return {
            plain:parse([{text:' cave '}]), none:parse([]),
            own:parse([{text:'a', orientation:'wsw', height:1.2, color:'#fa0'}, {text:'b', color:'--core'}]).map(s => Object.values(s)),
            ways:ORIENTATIONS.map(o => {
                const [x, y] = wayOf(o);
                return Math.round((Math.atan2(-y, x) * 180 / Math.PI + 360) % 360);
            }),
            // (Six of them the ways to the cells next to one)
            sides:hc.bridges.DIR_NAMES.map((d, i) => {
                const [x, y] = hc.hex.center(...hc.hex.dirs[i]), [ux, uy] = wayOf(d);
                return Math.abs(x * uy - y * ux) < 1e-6 && x * ux + y * uy > 0;
            }),
            bad:[bad({}), bad({text:' '}), bad({text:'a', orientation:'nne'}), bad({text:'a', height:0}), bad({text:'a', color:'no such color'}), parse('cave') === null],
            why:why.length, long:parse([{text:'x'.repeat(140)}])[0].text.length, most:parse([{text:'x'.repeat(100)}])[0].text
        };
    });
    expect(r).toEqual({
        plain:[{text:'cave', orientation:'ne', height:2, color:'white'}], none:[],
        own:[['a', 'wsw', 1.2, '#fa0'], ['b', 'ne', 2, '--core']],
        ways:[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330], sides:Array(6).fill(true), bad:Array(6).fill(true), why:5, long:100, most:'x'.repeat(100)
    });
});

test('a signpost\'s as tall as its tallest sign, and in the way; a layout\'s legend and a map file\'s fixtures give its signs, and only to what has them; it\'s saved with them', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, f = post(1, 0, [{text:'low', height:1}, {text:'high', height:3.2, orientation:'s'}]), out = {};
        out.tall = [g.fixtureHeight(f), g.fixtureHeight(post(3, 0)), g.fixtureHeight(post(4, 0, [{text:'low', height:1}]))];
        out.way = [g.isOpen(1, 0), g.fixtureDescription(f), g.fixtureDescription(post(3, 0))];
        const signs = [{text:'cave'}], layout = legend => hc.layoutKit.parseLayout({rows:['a'], legend:{a:legend}}, 'T').legend.a ?? null;
        out.legend = [layout({fixture:'signpost', signs})?.signs, layout({fixture:'chest', signs}), layout({fixture:'signpost', signs:[{}]})];
        const placed = (fixture, s) => hc.parsePlacedFixtures([{fixture, at:{place:'p'}, signs:s}], 'T')[0]?.own?.signs ?? null;
        out.placed = [placed('signpost', signs), placed('chest', signs), placed('signpost', [{}])];
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.saved = g.signsOf(g.fixtureAt(1, 0)).map(s => [s.text, s.orientation, s.height, s.color]);
        return out;
    });
    const cave = [{text:'cave', orientation:'ne', height:2, color:'white'}];
    expect(r).toEqual({
        tall:[3.2, 2, 1], way:[false, ['“low” (northeast)', '“high” (south)'], []],
        legend:[cave, null, null], placed:[cave, null, null], saved:[['low', 'ne', 1, 'white'], ['high', 's', 3.2, 'white']]
    });
});

test('pointed at, what each says is drawn out past it, the way it points, bold and in its color, none over another; not once it isn\'t', async ({page}) => {
    await page.evaluate(() => {
        post(2, 0, [{text:'cave', orientation:'n', color:'rgb(255, 0, 0)'}, {text:'undercroft'}, {text:'lake', orientation:'ene'}, {text:'home', orientation:'w', height:1.5},
            {text:'Mind the edge of the chasm past the trees, it is a long way down', orientation:'se'}]);
        window.drawn = [];
        const own = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...rest) {
            if (this.font.startsWith('700 ') || this.font.startsWith('bold ')) window.drawn.push({text, x, y, w:this.measureText(text).width / 2, size:parseFloat(this.font.match(/[\d.]+px/)[0]), color:this.fillStyle});
            return own.call(this, text, x, y, ...rest);
        };
    });
    await cameraStill(page);
    const look = async () => page.evaluate(() => {
        drawn.length = 0;
        hc.view.render(performance.now());
        return drawn.filter(d => ['cave', 'undercroft', 'lake', 'home'].includes(d.text) || d.text.startsWith('Mind') || d.text.endsWith('down'));
    });
    expect(await look()).toEqual([]);
    const [x, y] = await cellOnPage(page, 2, 0);
    await page.mouse.move(x, y);
    await expect.poll(async () => (await look()).length).toBe(6);
    const texts = await look(), at = Object.fromEntries(texts.map(t => [t.text, t])), box = await page.locator('canvas').first().boundingBox(),
        dx = t => at[t].x + box.x - x, dy = t => at[t].y + box.y - y;
    expect([at.cave.color, at.lake.color]).toEqual(['#ff0000', '#ffffff']);
    expect(Math.abs(dx('cave'))).toBeLessThan(40);
    expect(dy('cave')).toBeLessThan(-20);
    expect(dx('undercroft')).toBeGreaterThan(at.undercroft.w);
    expect(dy('undercroft')).toBeLessThan(dy('lake'));
    expect(dx('lake')).toBeGreaterThan(at.lake.w);
    expect(dx('home')).toBeLessThan(-at.home.w);
    for (const a of texts) for (const b of texts) {
        if (a !== b) expect(Math.abs(a.x - b.x) > a.w + b.w || Math.abs(a.y - b.y) > a.size * 1.1, a.text + ' / ' + b.text).toBe(true);
    }
});
