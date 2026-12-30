(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}, downloadBlob, prettyFormatJSON} = myt,
        
        {isObj, STORAGE_KEYS} = pkg,
        
        // Goes up whenever what's saved changes: saves of any other version aren't loaded
        // (nothing is kept just for them).
        SAVE_FORMAT_VERSION = 52,
        DEFAULT_STORAGE_KEY = STORAGE_KEYS.save,
        
        // The browser's database (IndexedDB) that saves are kept in, and its store of them, by
        // storage key, each {savedAt, text (a record, written out)}
        DATABASE = 'hexcreeper',
        STORE = 'saves',
        
        /*  Has the database's store of saves, opened for mode ('readonly' or 'readwrite'), do
            what ask(store) asks of it (a request). The promise has what it got, once it's done;
            it's rejected if it can't be. */
        askDatabase = (mode, ask) => new Promise((resolve, reject) => {
            const opening = indexedDB.open(DATABASE, 1);
            opening.onupgradeneeded = () => {opening.result.createObjectStore(STORE);};
            opening.onerror = () => {reject(opening.error);};
            opening.onsuccess = () => {
                const db = opening.result;
                try {
                    const all = db.transaction(STORE, mode), request = ask(all.objectStore(STORE));
                    all.oncomplete = () => {resolve(request.result);};
                    all.onabort = () => {reject(all.error);};
                } catch (err) {
                    reject(err);
                }
                db.close(); // (once that's done)
            };
        }),
        
        // The save in localStorage, if there's one (see PersistenceManager), as the database's are
        readLocal = key => {
            try {
                const text = localStorage.getItem(key);
                return text ? {savedAt:JSON.parse(text).savedAt, text} : null;
            } catch (err) {
                console.warn('Unable to read save', key, err);
                return null;
            }
        },
        clearLocal = key => {
            try {
                localStorage.removeItem(key);
            } catch (err) {
                console.warn('Unable to clear save', key, err);
            }
        },
        
        /*  How a record can be written out, by the name kept in its "format". Saves in the
            browser are always compact. */
        FORMATS = {
            compact: record => JSON.stringify(record),
            pretty: record => prettyFormatJSON(record)
        },
        
        /*  A save record of the game as it is now, written out in a format, saved at savedAt
            (an ISO string: now, if not given). */
        writeRecord = (game, format, savedAt = new Date().toISOString()) => FORMATS[format]({
            version:SAVE_FORMAT_VERSION,
            format,
            savedAt,
            data:game.exportToObj()
        }),
        
        /*  Returns why a record can't be used as a save, or null if it can. Only checks the
            outline. Problems deeper in the data are caught when it is restored. */
        validateRecord = record => {
            if (!isObj(record)) return i18n('save-problem-not-save');
            if (record.version !== SAVE_FORMAT_VERSION) {
                return i18n('save-problem-version', record.version);
            }
            if (!Object.hasOwn(FORMATS, record.format)) {
                return i18n('save-problem-format', record.format);
            }
            if (!isObj(record.data)) return i18n('save-problem-no-data');
            return null;
        };
    
    /*  Saves a game in the browser and restores it: the whole of it, not what differs from a
        new one.
        
        It's kept in the browser's database (Maynard, 12-30), which has room for it: till then
        it was in localStorage, whose 5 MB or so is for everything on the site, and a game that
        has been to every map can take half of that. A save that's still there is loaded, and
        goes once there's one in the database; and it's where one's kept if the browser won't
        have its database used. That takes the browser a moment, so open and save are
        promises; but what the save is (_saved) is kept here as well, so whether there's one,
        and restoring it, aren't.
        
        A save can also be exported to a file and imported again.
        
        Saved record: {version, format:"compact" | "pretty", savedAt:<ISO string>,
            data:<game.exportToObj()>} */
    pkg.PersistenceManager = new JS.Class('PersistenceManager', {
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(game, storageKey=DEFAULT_STORAGE_KEY) {
            this.game = game;
            this.storageKey = storageKey;
            this._saved = null; // the save there is, {savedAt, text}, once it's been read (see open)
        },
        
        
        // Accessors ///////////////////////////////////////////////////////////
        /*  The Date of the last save, or null if there is no save. */
        getLastSavedDate: function() {
            const savedAt = this._saved?.savedAt;
            return savedAt ? new Date(savedAt) : null;
        },
        
        hasSave: function() {return !!this._saved;},
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Reads the save there is, if any: to be done first. (The later, if there's one in
            both places: the database couldn't be used when it was saved.) */
        open: async function() {
            const key = this.storageKey, local = readLocal(key);
            let kept = null;
            try {
                kept = await askDatabase('readonly', store => store.get(key));
            } catch (err) {
                console.warn('Unable to read save', key, err);
            }
            this._saved = local && !(kept?.savedAt > local.savedAt) ? local : kept ?? null;
        },
        
        /*  Saves the game, as it is as this is called. The promise has whether it could. The
            save carries the turn it was made (see Game.markSaved), whether the game could be
            saved now or not (see Game.canSave: that's the caller's to check). */
        save: async function() {
            const {game, storageKey:key} = this, was = game.markSaved(), savedAt = new Date().toISOString();
            try {
                const saved = {savedAt, text:writeRecord(game, 'compact', savedAt)};
                try {
                    await askDatabase('readwrite', store => store.put(saved, key));
                    clearLocal(key);
                } catch (err) {
                    console.warn('Unable to save in the database', key, err);
                    localStorage.setItem(key, saved.text);
                }
                this._saved = saved;
                return true;
            } catch (err) {
                console.error('Save failed', err);
                game.lastSaveTurn = was;
                return false;
            }
        },
        
        /*  Returns null if the save was restored, otherwise the reason it failed, the game
            left as it was. A save that never will be (of another version, say) is cleared;
            one that should have been (its data made no sense here) is kept, to be tried
            again, till another's saved over it. */
        restore: function() {
            let record = null;
            try {
                record = JSON.parse(this._saved?.text ?? null);
            } catch (err) {
                console.warn('Unable to read save', this.storageKey, err);
            }
            const problem = validateRecord(record);
            if (problem) this.clear();
            return problem ?? this._goOnFrom(record);
        },
        
        /*  Downloads the game as it is now as a save file, in hc.cfg.EXPORT_FORMAT (compact
            if that isn't a known format). */
        export: function() {
            const format = Object.hasOwn(FORMATS, pkg.cfg.EXPORT_FORMAT) ? pkg.cfg.EXPORT_FORMAT : 'compact';
            this.game.markSaved(); // (an export is a save too: see Game.canSave)
            downloadBlob(new Blob([writeRecord(this.game, format)], {type:'application/json'}), 'hexcreeper-save.json');
        },
        
        /*  Carries on from a record read from a save file: it replaces the game, to be saved
            next. Returns null, or the reason it can't, the game and the save as they were. */
        importRecord: function(record) {return validateRecord(record) ?? this._goOnFrom(record);},
        
        /** @private The game's what's in record (one that's valid) from now on. Returns null, or
            the reason it can't be, the game as it was. */
        _goOnFrom: function(record) {
            try {
                this.game.importFromObj(record.data);
                return null;
            } catch (err) {
                console.error('Restore failed', err);
                return i18n('save-problem-not-applied');
            }
        },
        
        /*  Gets rid of the save. The promise is done once it's gone from the browser too. */
        clear: async function() {
            const key = this.storageKey;
            this._saved = null;
            clearLocal(key);
            try {
                await askDatabase('readwrite', store => store.delete(key));
            } catch (err) {
                console.warn('Unable to clear save', key, err);
            }
        }
    });
})(hc);
