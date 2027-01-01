import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, waitForGame, pressStart, SAVE_VERSION, T, CONFIRM, putFixture} from './helpers.mjs';

const mapsTitle = page => page.getByText(T('dlg-maps-title'), {exact:true}).filter({visible:true});

// Plays a few turns so there's something worth saving: placed pieces, moves, cells seen.
const playABit = page => page.evaluate(() => {
    const g = hc.app.game, c = g.getPlayerCore(), D = hc.hex.dirs;
    g.setGold(100);
    g.playerPlace(D[0][0], D[0][1], c);
    g.playerWait();
    g.playerWait();
    hc.view.draw();
});

// The parts of the game a save must bring back.
// The cells seen are brought up to date first, as drawing the board does, since a frame
// may not have been drawn since the last change.
const snapshot = page => page.evaluate(() => {
    hc.app.game.cellsInSight();
    const g = hc.app.game,
        T = g.gameMap.tileGenerator,
        sorted = a => [...a].sort();
    return {
        turn:g.turn, gold:g.goldHeld(), goldFound:g.goldFound, over:g.over, quadRadius:hc.app.game.gameMap.tileGenerator.quads.radius,
        pieces:[...g.pieces.values()].map(p => JSON.stringify(p)).sort(),
        terrain:[...g.gameMap.terrain.values()].map(t => JSON.stringify(t)).sort(),
        components:[T.type, g.gameMap.spawnGenerator.type, g.gameMap.enemyAI.type, JSON.stringify(g.gameMap.enemyAI.attrs)], rules:JSON.stringify(g.gameMap.rules),
        terrainQuads:sorted(T.terrainQuads), tiledQuads:sorted(T.tiledQuads), visitedQuads:sorted(T.visitedQuads),
        seenCells:sorted(g.gameMap.seenCells), borders:[...T.borders].map(String).sort(), corePath:g.gameMap.corePath,
        coreAt:hc.app.game.pieceAt(g.getPlayerCore().x, g.getPlayerCore().y)?.id === g.playerCoreId,
        selectedId:g.selectedId
    };
});

/*  The save the browser has, as the game will find it when it's next opened (see
    Persistence.js): its record, or null. */
const savedRecord = page => page.evaluate(async () => {
    const m = new hc.PersistenceManager(hc.app.game);
    await m.open();
    return JSON.parse(m._saved?.text ?? 'null');
});

// Whether it's in localStorage, not the browser's database
const isLocal = page => page.evaluate(() => localStorage.getItem('hc.save') !== null);

// The Save button, clicked once it can be (as it's next drawn), and its confirmation's
const pressSave = async page => {
    await expect(button(page, T('lbl-save'))).not.toHaveClass(/disabled/);
    await button(page, T('lbl-save')).click();
    await button(page, CONFIRM).click();
};
const saveWithButton = async page => {
    await pressSave(page);
    await expect(page.getByText(T('dlg-save-succeeded-title'), {exact:true}).filter({visible:true})).toBeVisible();
    await button(page, T('btn-acknowledge')).click();
};

test('saving with the header button, then reloading, carries on the same game', async ({page}) => {
    await startGame(page);
    await playABit(page);
    await saveWithButton(page);
    // Taken after saving: what's in sight is only worked out as the board is drawn, so
    // before then the cells seen may not be up to date yet.
    const before = await snapshot(page);
    expect((await savedRecord(page)).version).toBe(SAVE_VERSION);
    expect(await isLocal(page)).toBe(false);
    
    await page.reload();
    await waitForGame(page);
    expect(await snapshot(page)).toEqual(before);
});

test('Ctrl+S saves as the Save button does, asking first, with no dialog open; the browser never saves the page', async ({page}) => {
    await startGame(page);
    // (Whether the game kept the key from the browser)
    await page.evaluate(() => {
        window.addEventListener('keydown', e => {window.keptFromBrowser = e.defaultPrevented;}, true);
    });
    // (ControlOrMeta: ⌘ on a Mac, as the game takes it there, else Ctrl)
    const kept = () => page.evaluate(() => window.keptFromBrowser),
        asked = page.getByText(T('dlg-save-msg'), {exact:true}).filter({visible:true});
    await page.keyboard.press('ControlOrMeta+s');
    await expect(asked).toBeVisible();
    expect(await kept()).toBe(true);
    // With the dialog open it does nothing (no second dialog), still kept from the browser
    await page.keyboard.press('ControlOrMeta+s');
    expect(await kept()).toBe(true);
    await button(page, CONFIRM).click();
    await expect(page.getByText(T('dlg-save-succeeded-title'), {exact:true}).filter({visible:true})).toBeVisible();
    await button(page, T('btn-acknowledge')).click();
    await expect(asked).toHaveCount(0);
    expect([(await savedRecord(page)).version, await page.evaluate(() => hc.app.game.canSave())]).toEqual([SAVE_VERSION, false]);
    // Till it can be saved again (saveLockout), it does nothing, as the button does
    await page.keyboard.press('ControlOrMeta+s');
    expect(await kept()).toBe(true);
    await expect(asked).toHaveCount(0);
    // S alone still recenters, as ever (not a save)
    await page.evaluate(() => {hc.app.game.gameMap.rules.saveLockout = 0;});
    await page.keyboard.press('s');
    expect(await kept()).toBe(true);
    await expect(asked).toHaveCount(0);
});

test('a game\'s rules are saved with it, whatever its map now says', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.followersMost = '9 * level';
        const data = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        const before = g.gameMap.rules.followersMost;
        g.importFromObj(data);
        return [before, g.gameMap.rules.followersMost];
    })).toEqual(['floor(level / 4)', '9 * level']);
});

test('pieces\' status effects are saved with them', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.addEffect(c, 'exhausted', 2);
        const data = JSON.parse(JSON.stringify(g.exportToObj()));
        c.effects = [];
        g.importFromObj(data);
        return g.getPlayerCore().effects;
    })).toEqual([{id:'exhausted', countdown:2}]);
});

test('without a save, a reload starts a new game', async ({page}) => {
    await startGame(page);
    await playABit(page);
    await page.reload();
    await waitForGame(page);
    expect(await page.evaluate(() => hc.app.game.turn)).toBe(1);
});

// Has the browser keep a save that's no use: of version, with data that makes no sense
const keepBad = (page, version) => page.evaluate(version => new Promise((done, failed) => {
    const opening = indexedDB.open('hexcreeper', 1);
    opening.onerror = failed;
    opening.onsuccess = () => {
        const db = opening.result, all = db.transaction('saves', 'readwrite'),
            text = JSON.stringify({version, format:'compact', data:{turn:'nope'}});
        all.objectStore('saves').put({savedAt:'2026-12-30T00:00:00.000Z', text}, 'hc.save');
        all.oncomplete = () => done();
        all.onabort = failed;
        db.close();
    };
}), version);

for (const [what, version, stays] of [['of another version is cleared', SAVE_VERSION - 1, false],
    ['that can\'t be applied is kept, to try again', SAVE_VERSION, true]]) {
    test(`a save ${what}, with a message, then the maps are shown`, async ({page}) => {
        await startGame(page);
        await keepBad(page, version);
        await page.reload();
        await waitForGame(page);
        await expect(page.getByText(T('dlg-restore-failed-title'), {exact:true}).filter({visible:true})).toBeVisible();
        await expect(page.getByText(T(stays ? 'dlg-restore-kept-msg' : 'dlg-restore-failed-msg', stays ? T('save-problem-not-applied') :
            T('save-problem-version', version))).filter({visible:true})).toBeVisible();
        expect([await page.evaluate(() => hc.app.game.turn), await savedRecord(page) !== null]).toEqual([1, stays]);
        await expect(mapsTitle(page)).toHaveCount(0);
        await button(page, T('btn-acknowledge')).click();
        await expect(mapsTitle(page)).toBeVisible();
    });
}

test('after losing, a last save that can\'t be used shows the maps after the message', async ({page}) => {
    await startGame(page);
    // (Kept, it's tried again, as it was when the game was opened)
    await keepBad(page, SAVE_VERSION);
    await page.reload();
    await waitForGame(page);
    await button(page, T('btn-acknowledge')).click();
    await expect(mapsTitle(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mapsTitle(page)).toHaveCount(0);
    await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 50, 50);
        g.damage(g.getPlayerCore(), 99, e);
        hc.view.draw();
    });
    await button(page, T('btn-load-save')).click();
    await expect(page.getByText(T('dlg-restore-failed-title'), {exact:true}).filter({visible:true})).toBeVisible();
    await button(page, T('btn-acknowledge')).click();
    await expect(mapsTitle(page)).toBeVisible();
});

test('after losing, the last save can be loaded', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await playABit(page);
    await saveWithButton(page);
    const before = await snapshot(page); // after saving, as above
    
    await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 50, 50);
        g.damage(g.getPlayerCore(), 99, e);
        hc.view.draw();
    });
    await expect(page.getByText(T('dlg-game-over-title'), {exact:true}).filter({visible:true})).toBeVisible();
    await button(page, T('btn-load-save')).click();
    expect(await snapshot(page)).toEqual(before);
});

// Picks a file for the import after confirming it. contents is a string.
const importFile = async (page, contents) => {
    await button(page, T('lbl-import')).click();
    const chooser = page.waitForEvent('filechooser');
    await button(page, CONFIRM).click();
    await (await chooser).setFiles({name:'save.json', mimeType:'application/json', buffer:Buffer.from(contents)});
};

for (const format of ['compact', 'pretty']) {
    test(`a game exported to a ${format} file can be imported again, and is saved`, async ({page}) => {
        await startGame(page);
        await page.evaluate(format => {hc.cfg.EXPORT_FORMAT = format;}, format);
        await playABit(page);
        const before = await snapshot(page);
        
        const download = page.waitForEvent('download');
        await button(page, T('lbl-export')).click();
        const file = await download,
            contents = await (await file.createReadStream()).toArray().then(chunks => Buffer.concat(chunks).toString());
        expect(file.suggestedFilename()).toBe('hexcreeper-save.json');
        expect(JSON.parse(contents)).toMatchObject({version:SAVE_VERSION, format});
        expect(contents.includes('\n')).toBe(format === 'pretty');
        
        await button(page, T('lbl-new-game')).click();
        await pressStart(page);
        expect(await page.evaluate(() => hc.app.game.turn)).toBe(1);
        
        await importFile(page, contents);
        await expect(page.getByText(T('dlg-import-succeeded-title'), {exact:true}).filter({visible:true})).toBeVisible();
        expect(await snapshot(page)).toEqual(before);
        expect(await savedRecord(page)).toMatchObject({format:'compact', data:{turn:before.turn}});
    });
}

for (const [what, contents, msg] of [
    ['not JSON', 'not a save', 'That file is not a HexCreeper save file.'],
    ['not a save', JSON.stringify({version:SAVE_VERSION, format:'compact', data:{turn:'nope'}}), 'That file could not be imported because it could not be applied.'],
    ['without a format', JSON.stringify({version:SAVE_VERSION, data:{}}), 'That file could not be imported because it is in an unknown format (undefined).'],
    ['in an unknown format', JSON.stringify({version:SAVE_VERSION, format:'zipped', data:{}}), 'That file could not be imported because it is in an unknown format (zipped).'],
    // (Saves of any other version aren't loaded.)
    ['from an unsupported version', JSON.stringify({version:1, format:'compact', data:{}}), 'That file could not be imported because it is from an unsupported version (1).']
]) {
    test(`importing a file that is ${what} changes nothing`, async ({page}) => {
        await startGame(page);
        await playABit(page);
        const before = await snapshot(page);
        await importFile(page, contents);
        await expect(page.getByText(T('dlg-import-failed-title'), {exact:true}).filter({visible:true})).toBeVisible();
        await expect(page.getByText(msg, {exact:false})).toBeVisible();
        expect(await snapshot(page)).toEqual(before);
        expect(await savedRecord(page)).toBe(null);
    });
}

test('once saved, the game can\'t be saved (or exported) again till saveLockout turns have gone by', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {hc.app.game.gameMap.rules.saveLockout = 3;});
    const save = button(page, T('lbl-save')), exp = button(page, T('lbl-export'));
    await expect(save).not.toHaveClass(/disabled/);
    await saveWithButton(page);
    await expect(save).toHaveClass(/disabled/);
    await expect(exp).toHaveClass(/disabled/);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [g.saveTurnsLeft(), g.lastSaveTurn === g.turn];
    })).toEqual([3, true]);
    await expect(save).toHaveAttribute('title', /It can be saved again in 3 turns\./);
    for (let i = 0; i < 2; i++) await page.evaluate(() => {hc.app.game.playerWait(); hc.view.draw();});
    await expect(save).toHaveClass(/disabled/);
    await expect(save).toHaveAttribute('title', /It can be saved again next turn\./);
    await page.evaluate(() => {hc.app.game.playerWait(); hc.view.draw();});
    await expect(save).not.toHaveClass(/disabled/);
    // An export counts as a save.
    await page.evaluate(() => {hc.app.game.gameMap.rules.saveLockout = 3;});
    const download = page.waitForEvent('download');
    await exp.click();
    await download;
    await expect(save).toHaveClass(/disabled/);
});

test('a save loaded carries its turn, so it can\'t be saved at once; saveLockout 0 never waits', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(async () => {
        const g = hc.app.game, pm = new hc.PersistenceManager(g, 'hc.test-save'), out = [];
        g.gameMap.rules.saveLockout = 10;
        g.playerWait();
        out.push(g.canSave(), await pm.save(), g.canSave());
        g.lastSaveTurn = null;
        out.push(g.canSave(), pm.restore(), g.canSave(), g.saveTurnsLeft());
        g.gameMap.rules.saveLockout = 0;
        out.push(g.canSave());
        pm.clear();
        return out;
    });
    expect(r).toEqual([true, true, false, true, null, false, 10, true]);
});

test('a map\'s terrain and seen cells are saved small, and come back as they were, hp and all', async ({page}) => {
    await startGame(page);
    await playABit(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap;
        g.cellsInSight();
        // A wall hit (less than its whole hp), and open ground with something of its own on it
        const wall = g.makeWall(4, -3, 'stone_wall'), mud = g.makeGround(-4, 2, 'mud');
        wall.hp = Math.max(1, wall.hp - 1);
        mud.note = {a:1};
        m.terrain.set(g.key(4, -3), wall);
        m.terrain.set(g.key(-4, 2), mud);
        const data = JSON.parse(JSON.stringify(g.exportToObj())), saved = data.maps[0],
            copy = new hc.Game();
        copy.importFromObj(data);
        const same = store => [...store.values()]
                .every(t => JSON.stringify(copy.world.terrain.get(g.key(t.x, t.y))) === JSON.stringify(t)),
            seen = [...m.seenCells].sort((a, b) => a - b);
        return {
            packed:[Array.isArray(saved.terrain.keys), saved.terrain.keys.length === m.terrain.size,
                saved.terrain.hp.length >= 1, saved.terrain.more.length],
            terrain:[copy.world.terrain.size === m.terrain.size, same(m.terrain)],
            seen:JSON.stringify([...copy.world.seenCells].sort((a, b) => a - b)) === JSON.stringify(seen),
            // (Smaller by far than a list of the records)
            small:JSON.stringify(saved.terrain).length < JSON.stringify([...m.terrain.values()]).length / 4
        };
    });
    expect(r).toEqual({packed:[true, true, true, 1], terrain:[true, true], seen:true, small:true});
});

test('a flask with part of a milliliter in it (a font\'s last, or poured from another) is saved and loaded', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putFixture(page, 1, 0, 'font');
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = () => {
                const it = g.makeItem('flask');
                g.addItem(c, it, true);
                return it;
            }, [a, b] = [flask(), flask()], ml = (game, it) => game.liquidIn(game.findItem(game.getPlayerCore(), it.id).item).count;
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        g.fixtureAt(1, 0).liquid = {holy_water:123.456};
        const did = [g.playerFill(c, a.id, 'source:1,0'), g.playerPourInto(c, a.id, b.id, 23)], copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return [did, [a, b].map(it => ml(g, it).toFixed(3)), [a, b].every(it => ml(copy, it) === ml(g, it))];
    })).toEqual([[true, true], ['100.456', '23.000'], true]);
    // (None, or less than none, is no liquid; and there's no part of anything else)
    expect(await page.evaluate(() => {
        const g = hc.app.game, ok = (kind, count) => hc.Items.isInventory({items:[{...g.makeItem(kind, 1), count}]});
        return [ok('water', 0.4), ok('water', 0), ok('water', -1), ok('dart', 2), ok('dart', 1.5)];
    })).toEqual([true, false, false, true, false]);
});

test('when the last save was is known without reading it, each turn: a big one takes longer to read than a turn does', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(async () => {
        const g = hc.app.game, m = new hc.PersistenceManager(g), out = [m.getLastSavedDate(), m.hasSave()],
            again = async () => {
                const other = new hc.PersistenceManager(g);
                await other.open();
                return other.getLastSavedDate()?.toISOString();
            };
        out.push(await m.save(), m.hasSave(), await again() === m.getLastSavedDate().toISOString());
        // (The app's own: each turn, as it's drawn, its Save button says when)
        let reads = 0;
        const {getItem} = Storage.prototype, {open} = IDBFactory.prototype;
        Storage.prototype.getItem = function(k) {
            if (k === hc.STORAGE_KEYS.save) reads++;
            return getItem.call(this, k);
        };
        IDBFactory.prototype.open = function(...args) {
            reads++;
            return open.apply(this, args);
        };
        for (let i = 0; i < 5; i++) {
            g.playerWait();
            hc.app.update();
        }
        out.push(reads);
        await m.clear();
        out.push(m.getLastSavedDate(), m.hasSave(), await again());
        return out;
    });
    expect(r).toEqual([null, false, true, true, true, 0, null, false, undefined]);
});

test('a game can be loaded where somebody\'s led by one hired after them who lends them a strong back, or any other order', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, of = () => Object.fromEntries([...g.pieces.values()].map(p => [p.id, JSON.stringify(p.vitals)])),
            [early, farmhand, late] = ['soldier', 'farmhand', 'urchin'].map((b, i) => g.addFollower(c, c.x + 1 + i, c.y, {species:'human', backgrounds:[b]}));
        farmhand.stats.cha = 16;
        // Your character, and two more, led by the farmhand, with as much as they can carry with the help
        farmhand.parentId = null;
        for (const p of g.pieces.values()) delete p.fixedHp;
        for (const p of [c, early, late]) {
            p.stats.str = 10;
            const alone = (p.parentId = null, g.inventoryLimits(p).weight), led = (p.parentId = farmhand.id, g.inventoryLimits(p).weight);
            (out.carries ??= []).push(led > alone);
            for (let n = Math.floor(led * 0.9 / g.itemWeight(g.makeItem('long_sword'))); n > 0; n--) g.addItem(p, g.makeItem('long_sword'), true);
        }
        for (const p of g.pieces.values()) {
            g.setNeed(p, 'thirst', 100);
            g.syncVitals(p);
            g.setHp(p, Infinity);
        }
        g.settleBoons();
        for (const p of g.pieces.values()) g.syncVitals(p);
        const was = of();
        out.led = [c, early, late].every(p => g.parent(p) === farmhand) && c.id < farmhand.id;
        const o = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(o);
        out.same = Object.entries(of()).filter(([id, v]) => was[id] !== v).map(([id, v]) => [v, was[id]]);
        out.pieces = g.pieces.size;
        return out;
    });
    expect(r).toEqual({carries:[true, true, true], led:true, same:[], pieces:4});
});

test('a game too big for localStorage is saved, and carried on (Maynard, 12-30: a save that\'s been to every map could outgrow it)', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, mud = g.makeGround(-4, 2, 'mud');
        // (12 MB of it: the browser allows localStorage 5 or 10)
        mud.note = 'x'.repeat(12e6);
        g.gameMap.terrain.set(g.key(-4, 2), mud);
        try {
            localStorage.setItem('hc.save', JSON.stringify(g.exportToObj()));
            return 'fits';
        } catch (err) {
            return err.name;
        }
    })).toBe('QuotaExceededError');
    await saveWithButton(page);
    await page.reload();
    await waitForGame(page);
    expect(await page.evaluate(() => hc.app.game.gameMap.terrain.get(hc.app.game.key(-4, 2)).note.length)).toBe(12e6);
});

test('a save from before 12-30, in localStorage, is carried on; the next is in the browser\'s database, and it\'s gone', async ({page}) => {
    await startGame(page);
    await playABit(page);
    await page.evaluate(() => {hc.app.game.gameMap.rules.saveLockout = 0;});
    const before = await snapshot(page);
    await page.evaluate(version => {
        const g = hc.app.game;
        localStorage.setItem('hc.save', JSON.stringify({version, format:'compact', savedAt:'2026-12-29T20:00:00.000Z', data:g.exportToObj()}));
    }, SAVE_VERSION);
    await page.reload();
    await waitForGame(page);
    expect(await snapshot(page)).toEqual(before);
    await expect(button(page, T('lbl-save'))).toHaveAttribute('title', /Dec 29/);
    await page.evaluate(() => {hc.app.game.playerWait(); hc.view.draw();});
    await saveWithButton(page);
    expect([await isLocal(page), (await savedRecord(page)).data.turn]).toEqual([false, before.turn + 1]);
});

test('where the browser won\'t have its database used, a game\'s saved in localStorage; where it won\'t have either, it says it couldn\'t be, and it can be tried again at once', async ({page}) => {
    await startGame(page);
    await playABit(page);
    await saveWithButton(page);
    const refuse = both => page.evaluate(both => {
        IDBFactory.prototype.open = () => {throw new DOMException('no', 'SecurityError');};
        if (both) Storage.prototype.setItem = () => {throw new DOMException('no', 'QuotaExceededError');};
    }, both);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.saveLockout = 0;
        g.playerWait();
        g.playerWait();
        hc.view.draw();
    });
    await refuse(false);
    await saveWithButton(page);
    expect(await isLocal(page)).toBe(true);
    // The later of the two is the one that's carried on
    const before = await snapshot(page);
    await page.reload();
    await waitForGame(page);
    expect((await snapshot(page)).turn).toBe(before.turn);
    
    await refuse(true);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.playerWait();
        g.gameMap.rules.saveLockout = 5;
        g.lastSaveTurn = null;
        hc.view.draw();
    });
    await pressSave(page);
    await expect(page.getByText(T('dlg-save-failed-msg')).filter({visible:true})).toBeVisible();
    expect(await page.evaluate(() => hc.app.game.canSave())).toBe(true);
    await button(page, T('btn-acknowledge')).click();
    // An import's carried on all the same, saying it isn't saved
    const text = await page.evaluate(version => JSON.stringify({version, format:'compact', data:hc.app.game.exportToObj()}), SAVE_VERSION);
    await importFile(page, text);
    await expect(page.getByText(T('dlg-import-not-saved-msg')).filter({visible:true})).toBeVisible();
});
