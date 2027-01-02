/*  The combat log in words: each entry (see Combat.js, logCombat) as a line, and who it
    names, as the log and the info panel name them. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {formatXp, formatHeight, capitalize, VAR_XP, VAR_LEVEL} = pkg,
        
        /*  The name of who (see Combat.whoOf) in the log: an enemy's, or your core or piece;
            one out of your sight, "something unseen" (Maynard, 12-19: see
            Combat.logCombat). Capitalised if first in the line. */
        logName = (who, first=false) => {
            // (A name of yours, as you gave it.)
            if (who.name && !who.hidden) return who.name;
            const name = who.hidden ? i18n('log-unseen') : who.owner === 'enemy'
                ? pkg.enemies.get(who.enemyId ?? 'creeper')?.name ?? who.enemyId ?? '?'
                : i18n(who.core ? 'log-your-core' : 'log-your-piece');
            return first ? capitalize(name) : name;
        },
        
        // A skill's name, by its id (the id, if there's none: data since changed).
        skillName = id => pkg.skills.get(id)?.name ?? id,
        
        // (A name in the middle of a line: "Creeper fissure" as "creeper fissure")
        lowerFirst = s => String(s ?? '').charAt(0).toLowerCase() + String(s ?? '').slice(1),
        
        // What an entry is about, by its kind, for its color (Maynard, 12-19: fighting red,
        // XP green, gold yellow; see logKind)
        FIGHTING = new Set(['noticed', 'ambush', 'spotted', 'hit', 'soak', 'miss', 'fumble', 'destroyed', 'multikill', 'generator-broken']),
        LEARNING = new Set([VAR_XP, 'skill', VAR_LEVEL]),
        
        /*  What an entry of the combat log is about: 'combat', 'xp', 'gold' (gold
            collected), or null. */
        logKind = e => FIGHTING.has(e.kind) ? 'combat' : LEARNING.has(e.kind) ? 'xp' :
            e.kind === 'collect' && e.gold ? 'gold' : null,
        
        /*  An entry of the combat log (see Combat.js) in words, after its turn. */
        logLine = e => i18n('log-line', pkg.dayText(e.turn), logEntry(e)),
        
        /*  An entry of the combat log (see Combat.js) in words, without its turn. */
        logEntry = e => {
            const a = e.a && logName(e.a, true),
                d = e.d && logName(e.d, !e.a);
            let text;
            switch (e.kind) {
                case 'hit': text = i18n(e.crit ? 'log-crit' : 'log-hit', a, d, e.roll, e.chance, e.dmg); break;
                case 'ambush': text = i18n('log-ambush', a); break;
                case 'spotted': text = a ? i18n('log-spotted', a, d) : i18n('log-found', logName(e.d, false)); break;
                case 'noticed': text = i18n('log-noticed', a, d); break;
                case 'soak': text = i18n(e.crit ? 'log-crit-soak' : 'log-soak', a, d, e.roll, e.chance); break;
                case 'fumble': text = i18n('log-fumble-' + e.what, a, e.item); break;
                case 'miss': text = i18n('log-miss', a, d, e.roll, e.chance); break;
                case 'harm': text = i18n('log-harm', d, e.dmg); break;
                case 'choke': text = i18n('log-choke', d, e.dmg); break;
                case 'gas': text = i18n('log-gas', d, e.dmg, e.gas); break;
                case 'heat': text = i18n('log-heat', d, e.dmg, e.from.map(([k, name]) => i18n('log-heat-' + k, name)).join(i18n('log-heat-and'))); break;
                case 'cut': text = i18n('log-cut', d, e.dmg, e.on); break;
                // (A crystal's: see Discharges.js; and knocked back, see Knockback.js)
                case 'discharge': text = i18n('log-discharge', d, e.dmg, lowerFirst(e.what)); break;
                case 'discharge-miss': text = i18n('log-discharge-miss', d, lowerFirst(e.what), e.roll, e.chance); break;
                case 'flares': text = i18n('log-flares', lowerFirst(e.what)); break;
                case 'bursts': text = i18n('log-bursts', lowerFirst(e.what)); break;
                case 'stands-firm': text = i18n('log-stands-firm', a, e.roll, e.chance); break;
                case 'knocked':
                    text = e.height > 0 ? i18n(e.hp ? 'log-knocked-off' : 'log-knocked-off-unhurt', a, formatHeight(e.height), e.hp) :
                        i18n(e.cells === 1 ? 'log-knocked-one' : 'log-knocked', a, e.cells);
                    break;
                case 'blown':
                    text = e.height > 0 ? i18n(e.hp ? 'log-blown-off' : 'log-blown-off-unhurt', a, formatHeight(e.height), e.hp) : i18n('log-blown', a);
                    break;
                case 'gust-rising': text = i18n('log-gust-rising', i18n('way-' + pkg.bridges.DIR_NAMES[e.from])); break;
                case 'gust': text = i18n('log-gust', i18n('way-' + pkg.bridges.DIR_NAMES[e.from])); break;
                // (Updrafts: see Winds.js)
                case 'lifted': text = i18n('log-lifted', a); break;
                case 'lift-fell': text = i18n('log-lift-fell', a, e.hole); break;
                case 'knocked-in': text = i18n('log-knocked-in', a, e.hole); break;
                case 'knocked-down': text = i18n('log-knocked-down', a); break;
                case 'shrug': text = i18n('log-shrug', a, pkg.Damage.namesOf(e.type).name); break;
                case 'destroyed': text = e.linked ? i18n('log-destroyed-linked', d, e.linked) : i18n('log-destroyed', d); break;
                case VAR_XP:
                    text = e.skills?.length ? i18n('log-xp-skills', a, formatXp(e.xp),
                        e.skills.map(([id, n]) => i18n('log-xp-skill', skillName(id), formatXp(n))).join(', ')) :
                        i18n('log-xp', a, formatXp(e.xp));
                    break;
                case 'skill': text = i18n('log-skill', a, skillName(e.skill), e.level); break;
                case VAR_LEVEL: text = i18n('log-level', a, e.level); break;
                case 'multikill': text = i18n('log-multikill', e.count); break;
                case 'teleport':
                    // (By the wind, up or down a level: see Teleporters.js, look)
                    text = e.look ? i18n('log-' + e.look + (e.carried ? '-carried' : ''), a, e.carried) :
                        i18n(e.carried ? 'log-teleport-carried' : 'log-teleport', a, e.carried);
                    break;
                case 'enter-map': text = i18n('log-enter-map', a, e.map); break;
                // (Quests: see Quests.js, a node reached, and why one was left, as its exit says)
                case 'quest': text = i18n('log-quest', e.what); break;
                case 'quest-left': case 'heard': text = e.text; break;
                case 'hums': text = i18n('log-hums', lowerFirst(e.what), e.text); break; // (see Bound.js)
                // (Something that wasn't what it looked like: see Secrets.js)
                case 'secret': text = a ? i18n('log-secret', a, lowerFirst(e.what)) : i18n('log-secret-nobody', lowerFirst(e.what)); break;
                case 'feels-off': text = i18n('log-feels-off', a); break;
                case 'search': text = i18n('log-search', a); break;
                case 'lore': text = i18n('log-lore', e.what); break;
                // (What changes hands, from or to somebody or nobody in particular: see
                // Quests.js; and skills tried in conversation, see Talks.js)
                case 'taken':
                case 'given': text = i18n('log-' + e.kind + (e.from ? '' : '-nobody'), a, e.what, e.from); break;
                case 'talk-check': text = i18n('log-talk-check' + (e.success ? '' : '-fail'), a, skillName(e.skill), e.who, e.roll, e.chance); break;
                // (Praying and altars: Maynard, 12-20, see Prayer.js)
                case 'pray': text = i18n('log-pray', a, e.god); break;
                // (Followers: see Recruits.js)
                case 'hire': text = i18n(e.price ? 'log-hire' : 'log-hire-free', a, e.who, e.price); break;
                case 'made': text = i18n('log-made', a, e.who, e.what, e.price); break;
                case 'mend': text = i18n('log-mend', a, e.who, e.what, e.price); break; // (the smith: see Keepers.js)
                case 'persuade': text = i18n(e.success ? 'log-persuade' : 'log-persuade-fail', a, e.who, e.roll, e.chance); break;
                case 'part': text = i18n('log-part', a); break;
                case 'heads-home': text = i18n('log-heads-home', e.who); break; // (see Recruits.sendHome)
                case 'vanishes': text = i18n('log-vanishes', e.who); break;
                case 'altar-open': text = i18n('log-altar-open', e.altar); break;
                case 'sanctified': text = i18n('log-sanctified', e.altar); break;
                case 'wants-fire': text = i18n('log-wants-fire', e.altar); break;
                case 'treat': {
                    // (Whose wound, and what came of it: see SkillUses.playerTreat)
                    const whose = e.self ? i18n('log-treat-own', e.wound) : i18n('log-treat-other', d, e.wound),
                        what = e.outcome === 'fumble' ? (e.worse > 0 ? 'fumble-worse' : 'fumble') : e.outcome;
                    text = i18n('log-treat-' + what, a, whose, e.item, e.outcome === 'fumble' ? e.worse : e.hp, e.roll, e.chance);
                    break;
                }
                case 'pick-lock':
                    text = i18n(e.success ? 'log-pick-lock' : 'log-pick-lock-fail', a, e.what, e.roll, e.chance) +
                        (e.broke ? ' ' + i18n('log-pick-broke', a) : '');
                    break;
                case 'pick-pocket': text = i18n(e.success ? 'log-pick-pocket' : e.unaware ? 'log-pick-pocket-caught' : 'log-pick-pocket-fail', a, d, e.what, e.roll, e.chance); break;
                case 'tumble': text = i18n('log-tumble', a, d); break;
                case 'craft':
                    text = i18n((e.refines ? 'log-refine' : e.tans ? 'log-tan' : 'log-craft') + (e.success ? '' : e.kept ? '-kept' : '-fail'), a, e.success ? e.got : e.what, e.from, e.roll, e.chance);
                    break;
                case 'butcher':
                case 'harvest':
                    text = e.got?.length ? i18n('log-' + e.kind, a, e.what, e.got.join(', '), e.roll, e.chance) :
                        i18n('log-' + e.kind + '-fail', a, e.what, e.roll, e.chance);
                    break;
                // (Swimming, sinking: see Swimming.swimStep)
                case 'swim': text = i18n(e.tread ? 'log-swim-tread' : 'log-swim', a, e.roll, e.chance); break;
                case 'swim-fail': text = i18n('log-swim-fail', a, e.liquid, e.hp, e.roll, e.chance); break;
                case 'swim-held': text = i18n('log-swim-held', a, e.liquid, e.roll, e.chance); break;
                // (Diving for something: see Swimming.dive)
                case 'dive':
                case 'dive-held': text = i18n('log-' + e.kind, a, e.what, e.roll, e.chance); break;
                case 'dive-fail': text = i18n('log-dive-fail', a, e.what, e.hp, e.roll, e.chance); break;
                case 'sink': text = i18n('log-sink', a, e.liquid, e.hp); break;
                // (Swept along by a current: see Swimming.currentStep)
                case 'swept': text = e.hp ? i18n('log-swept-down', a, e.liquid, e.hp) : i18n('log-swept', a, e.liquid); break;
                case 'drift-in': text = i18n('log-drift-in', e.what, e.hole); break;
                case 'swept-in': text = i18n('log-swept-in', a, e.liquid, e.hole); break;
                // (Down a slide: see Slides.js)
                case 'slid': text = i18n(e.cells === 1 ? 'log-slid-one' : 'log-slid', a, e.cells); break;
                case 'slid-in': text = i18n('log-slid-in', a, e.hole); break;
                case 'slid-off': text = i18n(e.hp ? 'log-slid-off' : 'log-slid-off-unhurt', a, formatHeight(e.height), e.hp); break;
                case 'fixture-lost': text = i18n('log-fixture-lost', e.what, e.hole); break;
                // (Pushed or pulled: see Hauling.js)
                case 'haul': text = i18n('log-haul-' + e.how + (e.success ? '' : '-fail'), a, lowerFirst(e.what), e.roll, e.chance); break;
                // (See Elevators.js)
                case 'elevator': text = i18n(e.ends ? 'log-elevator-stops' : e.up ? 'log-elevator-up' : 'log-elevator-down', e.what); break;
                case 'elevator-heard': text = i18n('log-elevator-heard'); break;
                case 'lever': text = i18n(e.up ? 'log-lever-up' : 'log-lever-down', a, e.what); break;
                // (See Ladders.js, Beds.js)
                case 'bed-lay':
                case 'bed-roll':
                case 'ladder-set':
                case 'ladder-take': text = i18n('log-' + e.kind, a, e.what); break;
                case 'item-slid-in': text = i18n('log-item-slid-in', e.what, e.hole); break;
                // (A ramp or bridge gone from under it: see Fixtures.rampFell)
                case 'ramp-fell': text = i18n('log-ramp-fell', a, formatHeight(e.height), e.hp); break;
                case 'ramp-fell-in': text = i18n('log-ramp-fell-in', a, e.hole); break;
                case 'climb':  // (a failed one is a fall)
                    text = i18n('log-climb', a,
                        i18n(e.rise > 0 ? 'status-height-up' : 'status-height-down', formatHeight(Math.abs(e.rise))),
                        e.roll, e.chance);
                    break;
                case 'fall':
                    text = e.hp ? i18n('log-fall', a, formatHeight(e.height), e.hp, e.roll, e.chance) :
                        i18n('log-fall-unhurt', a, formatHeight(e.height), e.roll, e.chance);
                    break;
                case 'lamp-low': text = i18n('log-lamp-low', a, e.what, e.fuel); break;
                case 'lamp-out': text = i18n('log-lamp-out', a, e.what, e.fuel); break;
                // (Parasites: see Ailments.js)
                case 'ail':
                case 'cured': text = i18n('log-' + e.kind, a, e.what); break;
                case 'wasting': text = i18n('log-wasting', a, e.what, e.left, e.need); break;
                // (On the fire: see Cooking.js)
                case 'cook': text = i18n('log-cook', a, e.what); break;
                case 'cooked': text = i18n('log-cooked', capitalize(e.what), e.got.join(', ')); break;
                case 'steep': text = i18n('log-steep', a, e.what, e.into); break;
                case 'boiled-dry': text = i18n('log-boiled-dry', e.what); break;
                case 'cook-over': text = i18n('log-cook-over', e.what); break;
                // (Lighting something, and torches: see Lighting.js)
                case 'light':
                    text = e.chance === undefined ? i18n('log-light-sure', a, e.what) :
                        i18n(e.success ? 'log-light' : 'log-light-fail', a, e.what, e.roll, e.chance);
                    break;
                case 'torch-low':
                case 'torch-out':
                case 'torch-doused':
                case 'torch-airless': text = i18n('log-' + e.kind, a, e.what); break;
                // (Into a hole, for good: see Reach._move; its own blood: see Bodies.playerCut)
                case 'put-in': text = i18n('log-put-in', a, e.what, e.hole); break;
                case 'cut-self': text = i18n('log-cut-self', a, e.what, e.hp, e.blood); break;
                case 'leap': text = i18n('log-leap', a); break;
                case 'jump-down': text = i18n('log-jump-down', a, formatHeight(e.height), e.hp); break;
                // (A slip, falling prone: see Prone.slipStep)
                case 'guarded': text = i18n('log-guarded', a, d); break;
                case 'scrounged': text = i18n('log-scrounged', a, e.what, e.corpse); break;
                case 'stirred': text = i18n('log-stirred', a); break;
                // (What eats what lies about: see Devourers.js)
                case 'left-ore': text = i18n('log-left-ore', a, e.what); break;
                case 'ate-metal': case 'ate-loose': text = i18n('log-ate-loose', a, e.what); break; // ('ate-metal': in older saves)
                case 'laid-egg': text = i18n('log-laid-egg', a, e.what); break;
                case 'hatched': text = i18n('log-hatched', capitalize(e.what), e.into); break;
                case 'corroded': text = i18n('log-corroded', a, d, e.what, e.n); break;
                case 'ate-carried': text = i18n('log-ate-carried', a, d, e.what); break;
                case 'grew': text = i18n('log-grew', a, e.into); break;
                case 'generator-spent': text = i18n(e.crumbles === false ? 'log-generator-empty' : 'log-generator-spent', lowerFirst(e.what)); break;
                case 'floored': text = i18n('log-floored', a, d); break;
                case 'slip': text = i18n('log-slip', a, lowerFirst(e.on), e.roll, e.chance); break;
                case 'collect': text = i18n('log-collect', a, e.what); break;
                // (By itself: see AutoEat.js)
                case 'ate':
                case 'no-meal': text = i18n('log-' + e.kind + '-' + e.how, a, e.what); break;
                // (A creature generator: see Spawners.js)
                case 'generator-seen': text = i18n('log-generator-seen', lowerFirst(e.what)); break;
                case 'generator-broken': text = i18n('log-generator-broken', a, lowerFirst(e.what)); break;
                case 'cleansed': text = a ? i18n('log-cleansed', a, lowerFirst(e.what)) : i18n('log-cleansed-self', lowerFirst(e.what)); break;
                case 'shovel': text = i18n('log-shovel', a, e.what); break;
                case 'worn': text = i18n('log-worn', a, e.item, e.condition); break;
                case 'broke': text = i18n('log-broke', a, e.item); break;
                case 'jarred': text = i18n('log-jarred', lowerFirst(e.what), e.items.join(', ')); break;
                case 'repair': text = i18n(e.success ? 'log-repaired' : 'log-repair-failed', a, e.item, e.condition,
                    e.roll, e.chance) + (e.kit ? ' ' + i18n('log-repair-kit', e.kit) : ''); break;
                case 'pickup': text = i18n('log-pickup', a, e.what); break;
                default: text = e.kind;
            }
            return text;
        };
    
    /*  Boons in words (see Boons.js), in a list ('' for none): boons, [[key, n]] or a Map of
        them, each n times size (a trait lent, as it is): "+2 damage, +2 First Aid (untrained
        too), Backstabber (+1 damage flanking)". */
    pkg.boonText = (boons, size = 1) => {
        const all = new Map(boons);
        return [...all].filter(([k, n]) => !k.startsWith('use:') && n * size > 0).map(([k, n]) => {
            const [kind, id] = k.split(':'), v = pkg.boonSized(k, n, size);
            if (kind === 'trait') {
                const t = pkg.traitById(id);
                return i18n(t?.flankDamage ? 'boon-trait-flank' : 'boon-trait', t?.name ?? id, t?.flankDamage);
            }
            return kind !== 'skill' ? i18n('boon-' + kind, v) :
                i18n(all.has('use:' + id) ? 'boon-skill-untrained' : 'boon-skill', v, pkg.skills.get(id)?.name ?? id);
        }).join(', ');
    };
    
    pkg.logText = {logLine, logEntry, logKind, logName};
})(hc);
