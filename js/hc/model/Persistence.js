(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}, downloadBlob, prettyFormatJSON} = myt,
        
        {isObj, STORAGE_KEYS} = pkg,
        
        // Goes up whenever what's saved changes: saves of any other version aren't loaded
        // (nothing is kept just for them).
        SAVE_FORMAT_VERSION = 52,
        DEFAULT_STORAGE_KEY = STORAGE_KEYS.save,
        
        readStorage = key => {
            try {
                const txt = localStorage.getItem(key);
                return txt ? JSON.parse(txt) : null;
            } catch (err) {
                console.warn('Unable to read save', key, err);
                return null;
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
    
    /*  Saves a game to localStorage and restores it, as in TimeCorps. The game's state is
        small, so the whole of it is saved rather than what differs from a new game.
        
        A save can also be exported to a file and imported again.
        
        Saved record: {version, format:"compact" | "pretty", savedAt:<ISO string>,
            data:<game.exportToObj()>} */
    pkg.PersistenceManager = new JS.Class('PersistenceManager', {
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(game, storageKey=DEFAULT_STORAGE_KEY) {
            this.game = game;
            this.storageKey = storageKey;
            this._savedAt = undefined; // when the last save was, once it's been read (null: there's none)
        },
        
        
        // Accessors ///////////////////////////////////////////////////////////
        /*  The Date of the last save, or null if there is no save. (Read from the save only
            once: it's asked for each turn, and reading a big one takes longer than the turn.) */
        getLastSavedDate: function() {
            if (this._savedAt === undefined) this._savedAt = readStorage(this.storageKey)?.savedAt ?? null;
            return this._savedAt ? new Date(this._savedAt) : null;
        },
        
        hasSave: function() {return readStorage(this.storageKey) != null;},
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Returns whether it saved. The save carries the turn it was made (see
            Game.markSaved), whether the game could be saved now or not (see Game.canSave:
            that's the caller's to check). */
        save: function() {
            const was = this.game.markSaved(), at = new Date().toISOString();
            try {
                localStorage.setItem(this.storageKey, writeRecord(this.game, 'compact', at));
                this._savedAt = at;
                return true;
            } catch (err) {
                console.error('Save failed', err);
                this.game.lastSaveTurn = was;
                return false;
            }
        },
        
        /*  Returns null if the save was restored, otherwise the reason it failed, the game
            left as it was. A save that never will be (of another version, say) is cleared;
            one that should have been (its data made no sense here) is kept, to be tried
            again, till another's saved over it. */
        restore: function() {
            const record = readStorage(this.storageKey);
            let problem = record ? validateRecord(record) : i18n('save-problem-not-save');
            if (problem) {
                this.clear();
            } else {
                try {
                    this.game.importFromObj(record.data);
                } catch (err) {
                    console.error('Restore failed', err);
                    problem = i18n('save-problem-not-applied');
                }
            }
            return problem;
        },
        
        /*  Downloads the game as it is now as a save file, in hc.cfg.EXPORT_FORMAT (compact
            if that isn't a known format). */
        export: function() {
            const format = Object.hasOwn(FORMATS, pkg.cfg.EXPORT_FORMAT) ? pkg.cfg.EXPORT_FORMAT : 'compact';
            this.game.markSaved(); // (an export is a save too: see Game.canSave)
            downloadBlob(new Blob([writeRecord(this.game, format)], {type:'application/json'}), 'hexcreeper-save.json');
        },
        
        /*  Carries on from a record read from a save file: it replaces the game, and is saved.
            Returns null on success, otherwise the reason it failed. A record that can't be
            used leaves the game and the save as they were; if only the saving fails, the game
            has still been replaced. */
        importRecord: function(record) {
            let problem = validateRecord(record);
            if (!problem) {
                try {
                    this.game.importFromObj(record.data);
                } catch (err) {
                    console.error('Import failed', err);
                    problem = i18n('save-problem-not-applied');
                }
            }
            if (!problem && !this.save()) problem = i18n('save-problem-storage-blocked');
            return problem;
        },
        
        clear: function() {
            this._savedAt = undefined;
            try {
                localStorage.removeItem(this.storageKey);
            } catch (err) {
                console.warn('Unable to clear save', err);
            }
        }
    });
})(hc);
