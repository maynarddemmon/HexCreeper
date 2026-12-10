/*  Checking the game's data (pkg.check: helpers, not a module of Game).
    
    Predicates, each named for exactly what passes, with what it wants in words (its
    says, for messages): text is non-empty text; optString, text if given (undefined
    passes, as "" does); num, any number (not NaN or infinite); nonNeg, a number at least
    0; pos, above 0; nat, a whole number at least 0; and so on below. A test that's
    optional says so in its name (optString, optBool, optPercent), so a parser can't
    take "may be missing" for "must be there", or "at least 0" for "any number".
    
    Problems (check.problems()) collects what's wrong with an entry as a parser goes,
    each with where it is in the entry ("tool.solids.penetration") and why: a parser given
    one (see Subtypes.js) says why it refuses an entry, and the error names it: "Bad item
    pickaxe: volume: should be a number, at least 0 (it's -1)". */
(pkg => {
    'use strict';
    
    const {isObj, isNatNum, isIntOfAtLeast} = pkg,
        
        // How long a value shown in a message can be
        SHOW_MAX = 60,
        
        // fn, with says: what it wants, in words (after "should be")
        says = (fn, text) => Object.assign(fn, {says:text}),
        
        // A value as a message shows it: as JSON, cut short
        show = v => {
            let text;
            try {
                text = v === undefined ? 'missing' : JSON.stringify(v) ?? String(v);
            } catch {
                text = String(v);
            }
            return text.length > SHOW_MAX ? text.slice(0, SHOW_MAX - 1) + '…' : text;
        },
        
        text = says(v => typeof v === 'string' && v !== '', 'text'),
        num = says(v => typeof v === 'number' && Number.isFinite(v), 'a number'),
        nonNeg = says(v => Number.isFinite(v) && v >= 0, 'a number, at least 0'),
        nat = says(isNatNum, 'a whole number, at least 0'),
        percent = says(v => Number.isFinite(v) && v >= 0 && v <= 100, 'a percentage (0 to 100)'),
        
        // [min, max], each passing test (a whole number, at least 0, if not given), min no
        // more than max
        range = (test = nat) => says(v => Array.isArray(v) && v.length === 2 && v.every(test) && v[0] <= v[1],
            `[min, max], each ${test.says ?? 'a value'}, min no more than max`);
    
    /*  What's wrong with an entry (see above): a list of messages, shared by every
        Problems made from it by at, each with its own path. */
    class Problems {
        constructor(path = '', list = []) {
            this.path = path;
            this.list = list;
        }
        
        /*  The same problems, for what's at key within this (a property, or a list's
            index). */
        at(key) {
            const step = typeof key === 'number' ? `[${key}]` : String(key);
            return new Problems(this.path && typeof key !== 'number' ? this.path + '.' + step : this.path + step, this.list);
        }
        
        /*  Something here is wrong, why (and what it is, value, if given: shown). Returns
            false. */
        bad(why, ...value) {
            this.list.push((this.path ? this.path + ': ' : '') + why + (value.length ? ` (it's ${show(value[0])})` : ''));
            return false;
        }
        
        /*  Each of checks, [key, test, why]: test a predicate (see above) of entry[key],
            or whether it's all right (true or false; key then names what's wrong, and why
            says how); why, what's wrong (if not given: "should be" the predicate's says).
            Each that fails is recorded at its key, with entry[key] shown if entry has it.
            Returns whether every one passed. */
        all(entry, checks) {
            let ok = true;
            for (const [key, test, why] of checks) {
                const good = typeof test === 'function' ? !!test(entry?.[key]) : !!test;
                if (!good) {
                    // (What it is, if entry has it, or what a predicate was given)
                    const shown = typeof test === 'function' || (isObj(entry) && Object.hasOwn(entry, key)) ? [entry?.[key]] : [];
                    this.at(key).bad(why ?? 'should be ' + (test?.says ?? 'something else'), ...shown);
                    ok = false;
                }
            }
            return ok;
        }
        
        /*  Whether nothing's wrong (yet). */
        get ok() {return !this.list.length;}
        
        /*  What's wrong, in words: each message, in the order found. */
        toString() {return this.list.join('; ');}
    }
    
    pkg.check = {
        says,
        show,
        
        // ---- Predicates (see above) ----
        text,
        string:says(v => typeof v === 'string', 'text (or "")'),
        optString:says(v => v === undefined || typeof v === 'string', 'text, if given'),
        optText:says(v => v === undefined || text(v), 'text, if given'),
        num,
        nonNeg,
        pos:says(v => Number.isFinite(v) && v > 0, 'a number above 0'),
        int:says(Number.isInteger, 'a whole number'),
        nat,
        intAtLeast:min => says(v => isIntOfAtLeast(v, min), `a whole number, at least ${min}`),
        between:(min, max) => says(v => Number.isFinite(v) && v >= min && v <= max, `a number from ${min} to ${max}`),
        intBetween:(min, max) => says(v => Number.isInteger(v) && v >= min && v <= max,
            `a whole number from ${min} to ${max}`),
        percent,
        optPercent:says(v => v === undefined || percent(v), 'a percentage (0 to 100), if given'),
        bool:says(v => typeof v === 'boolean', 'true or false'),
        optBool:says(v => v === undefined || typeof v === 'boolean', 'true or false, if given'),
        obj:says(isObj, 'an object ({...})'),
        listOf:test => says(v => Array.isArray(v) && v.every(test), `a list of ${test.says ?? 'values'}`),
        oneOf:list => says(v => list.includes(v), 'one of ' + list.map(v => JSON.stringify(v)).join(', ')),
        range,
        natRange:range(nat),
        
        /*  A new Problems (see above), at path. */
        problems:(path = '') => new Problems(path),
        Problems
    };
})(hc);
