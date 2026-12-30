/*  The time of day (Maynard, 12-29): how a turn's told, and how it lights the maps the sky's
    over (a map file's "daylight": see GameMap.js), the town. It lights them, and by day they can be
    seen across from further off (see "sight", below).
    
    A day is environs.json5's "day"'s turns long, and starts at dawn, as a game does: turn 345
    is Day 1.345, and turn 1345 Day 2.345. Its times ([{at (the turn of the day it comes),
    name, light (0 to 1), tint}], the first at 0) say how light it is, and of what color, going
    evenly from each to the next; one without a name is only a step on the way, still called
    what the last one is. Its lights, the sun and the moon ([{from, to (turns of the day),
    angle:[as it rises, as it sets], length:[low, high], strength}]) are what shadows fall
    from, as the "shadow" light is on other maps (see Solids.js, defineShadow): turning from
    one angle to the other, its shadows longest low and shortest high, strength times as strong
    as those, and nothing at first and at last, so they don't jump as one takes the other's
    place. By day everything under the sky can be seen from further off: "sight", {from, to
    (turns of the day), times (as far), over}, coming in and going out over that many turns, at
    each end of it (see Sight.sunTimes). */
(pkg => {
    'use strict';
    
    const RISES = 0.25,   // how high a light is (of its highest) by when its shadows are at their strongest
        TURNS_BY = 2,     // the angle shadows fall at goes this many degrees at a time, so what's drawn by it isn't drawn again each turn
        isTurn = v => Number.isInteger(v) && v >= 0,
        isShare = v => Number.isFinite(v) && v >= 0 && v <= 1,
        isPair = v => Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n) && n >= 0),
        mix = (a, b, u) => a + (b - a) * u,
        step = (v, by) => Math.round(v / by) * by;
    
    // (Always light, by no name, till the data's in)
    let day = {turns:1000, times:[{at:0, name:'', light:1, tint:[1, 1, 1]}], lights:[], sight:null},
        now = null; // the last turn's skyOf: it's asked over and over
    
    /*  A tint (what color light is) as its red, green and blue, 0 to 1 each, from "#rrggbb"; or
        null if it isn't one. */
    pkg.tintOf = text => /^#[0-9a-f]{6}$/i.test(text) ? [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16) / 255) : null;
    
    /*  Sets the day from environs.json5's "day", with a warning, and as it was, if it can't
        be. */
    pkg.defineDay = data => {
        if (data === undefined) return;
        const {turns, times = [], lights = [], sight = null} = data ?? {},
            inDay = v => isTurn(v) && v <= turns,
            all = times.map(({at, name = '', light, tint}) => ({at, name, light, tint:pkg.tintOf(tint)}));
        if (isTurn(turns) && turns > 0 && all[0]?.at === 0 && all[0].name &&
            all.every((t, i) => inDay(t.at) && (!i || t.at > all[i - 1].at) && isShare(t.light) && t.tint) &&
            lights.every(l => inDay(l.from) && inDay(l.to) && l.from < l.to && isPair(l.angle) && isPair(l.length) && isShare(l.strength)) &&
            (!sight || inDay(sight.from) && inDay(sight.to) && isTurn(sight.over) && sight.to - sight.from >= 2 * sight.over && sight.times >= 1)) {
            day = {turns, times:all, lights, sight};
            now = null;
        } else {
            console.warn('environs.json5 day cannot be', data);
        }
    };
    
    /*  When a turn is: {day (from 1), at (the turn of the day), time (its name)}. */
    pkg.dayOf = turn => {
        const at = turn % day.turns;
        return {day:Math.floor(turn / day.turns) + 1, at, time:day.times.findLast(t => t.name && t.at <= at)?.name ?? ''};
    };
    
    /*  A turn as it's shown, "2.345": its day, and its turn of it. */
    pkg.dayText = turn => {
        const {day:n, at} = pkg.dayOf(turn);
        return n + '.' + String(at).padStart(String(day.turns - 1).length, '0');
    };
    
    /*  How the sky lights what's under it on a turn: {turn, light ([red, green, blue], 0 to 1), angle,
        length (as the "shadow" light's), strength (of its shadows, 0 to 1), up (how far it's
        come to light one side of a thing more than the other, 0 to 1), sees (how many times as far
        off what's under it can be seen: 1, or more)}. */
    pkg.skyOf = turn => {
        if (now?.turn === turn) return now;
        const {at} = pkg.dayOf(turn), {turns, times, lights} = day,
            i = times.findLastIndex(t => t.at <= at), from = times[i], to = times[i + 1] ?? {...times[0], at:turns},
            u = (at - from.at) / (to.at - from.at), light = mix(from.light, to.light, u),
            on = lights.find(l => l.from <= at && at < l.to),
            sky = {turn, light:from.tint.map((v, k) => light * mix(v, to.tint[k], u)), angle:90, length:0.2, strength:0, up:0, sees:1};
        if (on) {
            const gone = (at - on.from) / (on.to - on.from), high = Math.sin(Math.PI * gone);
            sky.angle = step(mix(...on.angle, gone), TURNS_BY);
            sky.length = mix(...on.length, high);
            sky.up = Math.min(1, high / RISES);
            sky.strength = sky.up * on.strength;
        }
        if (day.sight) {
            const {from, to, times:most, over} = day.sight;
            sky.sees = mix(1, most, Math.max(0, Math.min(1, Math.min(at - from, to - at) / Math.max(1, over))));
        }
        return now = sky;
    };
})(hc);
