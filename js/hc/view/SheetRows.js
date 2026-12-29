(pkg => {
    'use strict';
    
    /*  What the character sheet says of a piece (see CharacterSheet.show: describe), its pages'
        rows, in words. */
    const {I18N:{get:i18n}} = myt,
        
        {
            view:{game}, formatAp, formatXp, formatWeight, formatRange, NEEDS, VITAL_UNIT,
            statusText:{formatEffects, encumbranceShown, encumbranceWord}, logText:{logName}
        } = pkg,
        
        /*  Piece p's need, for the character sheet: "62/100", and what it's like, if it isn't
            in the middle ("62/100 · Parched"); or a dash, without needs. */
        formatNeed = (p, need) => {
            const v = game.needValue(p, need);
            let retval = '—';
            if (v != null) {
                const level = game.needLevel(p, need),
                    text = Math.floor(v / VITAL_UNIT) + '/' + Math.floor(game.needBounds(p, need).max / VITAL_UNIT);
                retval = level === 'mid' ? text : i18n('sheet-need-level', text, i18n('need-' + need + '-' + level));
            }
            return retval;
        },
        
        // The names of the backgrounds with these ids, in a list ('' for none)
        backgroundNames = ids => ids.map(id => pkg.backgrounds.get(id)?.name ?? id).join(', '),
        
        // The boons piece q has, by who they're from ([] for none: see Boons.js)
        boonsHadText = q => {
            const by = new Map();
            for (const {key, n, from} of game.boonsHad(q)) by.set(from, [...by.get(from) ?? [], [key, n]]);
            return [...by].map(([from, boons]) => i18n('sheet-boons-had-from', logName(game.whoOf(from), true), pkg.boonText(boons)));
        },
        
        // The rows for piece q's skills in its character sheet: every skill a character can
        // have (not npcOnly), by group, in the data's order within each (see
        // CharacterSheet.show: describe).
        skillRows = q => {
            const groups = pkg.skillGroups(),
                order = new Map(groups.map((g, i) => [g.id, i]));
            return pkg.skills.list().filter(s => !s.npcOnly)
                .sort((s, t) => (order.get(s.group) ?? order.size) - (order.get(t.group) ?? order.size))
                .map(s => {
                    const progress = game.skillProgress(q, s.id);
                    return {
                        id:s.id, name:s.name, tip:s.description, group:groups.find(g => g.id === s.group)?.name ?? '',
                        level:game.skillLevel(q, s.id), value:Math.floor(game.skillValue(q, s.id)),
                        ability:game.skillAbility(q, s.id), abilityExpr:s.abilityExpr,
                        xp:progress ? i18n('sheet-skill-xp', formatXp(progress.xp), formatXp(progress.need)) :
                            i18n('sheet-skill-max'),
                        share:progress ? progress.xp / progress.need : 1,
                        parts:game.skillLevelParts(q, s.id),
                        trained:game.isTrained(q, s.id), favored:game.isFavored(q, s.id), innate:!!s.innate,
                        usable:game.canUseSkill(q, s.id)
                    };
                });
        },
        
        // The rows for the traits piece q could buy, or has, in its character sheet, as trees
        // (see CharacterSheet.show: describe; TraitPoints.js)
        traitName = id => pkg.traitById(id)?.name ?? id,
        traitRows = q => game.traitTrees().map(({id, depth, root}) => {
            const t = pkg.traits.get(id);
            return {
                id, name:t.name, tip:t.description, depth, root, cost:t.cost, has:game.hasTrait(q, id),
                needs:t.requires.map(entry => entry.split('|').map(traitName).join(i18n('sheet-trait-or'))).join(', ')
            };
        }),
        
        // Piece q's traits that have no type (not its backgrounds: see Traits.js)
        plainTraits = q => game.traitsOf(q).filter(t => !t.type),
        
        // What piece q's character sheet says of it, by what of it
        SHEET_ROWS = {
            info:q => [
                // (Maynard, 12-18: its name the sheet's title, its species here)
                [i18n('sheet-species'), pkg.species.get(q.species)?.name ?? ''],
                [i18n('sheet-level'), q.level],
                [i18n('sheet-xp'), formatXp(q.xp) + '/' + formatXp(game.xpRule('xpToLevel', q))],
                [i18n('sheet-effects'), formatEffects(q) || i18n('sheet-effects-none')],
                // (Its wounds, newest first: see Vitals.js, Wounds)
                [i18n('sheet-wounds'), [...q.wounds ?? []].reverse().map(w => pkg.woundText(w)).join(', ') || i18n('sheet-wounds-none')],
                ...NEEDS.map(need => [i18n('sheet-' + need), formatNeed(q, need)]),
                // (No Equipped line: Maynard, 12-18, the Inventory shows that)
                [i18n('sheet-encumbrance'), (() => {
                    const shown = encumbranceShown(q), word = encumbranceWord(q),
                        text = shown &&
                            i18n('sheet-encumbrance-value', shown.text, formatWeight(shown.value), formatWeight(shown.max));
                    return !shown ? '—' : word ? i18n('sheet-need-level', text, word) : text;
                })()],
                [i18n('sheet-backgrounds'), backgroundNames(game.backgroundIds(q)) || i18n('sheet-backgrounds-none')],
                // (What it does for those it leads, and those that lead it for it: Maynard,
                // 12-25, see Boons.js)
                [i18n('sheet-boons-given'), pkg.boonText(game.boonsGiven(q), game.boonSize(q)) || i18n('sheet-backgrounds-none'),
                    i18n('sheet-boons-given-tip')],
                [i18n('sheet-boons-range'), i18n('sheet-boons-range-value', game.boonRange(q), q.rank), i18n('sheet-boons-range-tip')],
                [i18n('sheet-boons-had'), boonsHadText(q).join('; ') || i18n('sheet-backgrounds-none'),
                    [...boonsHadText(q), i18n('sheet-boons-had-tip')].join('\n')],
                // (Its traits, what each is in its tooltip: see Traits.js; Maynard, 12-14. Not
                // its backgrounds, which are traits of their own type, above)
                [i18n('sheet-traits'), plainTraits(q).map(t => t.name).join(', ') || i18n('sheet-traits-none'),
                    plainTraits(q).map(t => i18n('sheet-trait-tip', t.name, t.description)).join('\n')]
            ],
            combat:q => [
                [i18n('sheet-hp'), game.hpShown(q) + '/' + game.maxHpShown(q)],
                [i18n('sheet-ap'), formatAp(q.ap) + '/' + formatAp(game.apMax(q))],
                [i18n('sheet-recovery'), i18n('sheet-recovery-value', formatAp(game.apRecovery(q)))],
                [i18n('sheet-initiative'), formatAp(game.apRule('apInitiative', q))],
                // (The tallest thing it can jump over: Maynard, 12-22)
                [i18n('sheet-jump'), i18n('sheet-jump-value', game.jumpHeightOf(q).toFixed(2))],
                // (And with a pole in hand, vaulting: Maynard, 12-29)
                ...(v => v ? [[i18n('sheet-vault'), i18n('sheet-vault-value', (v.over * game.jumpHeightOf(q)).toFixed(2), 2 + v.far)]] :
                    [])(game.vaultOf(q)),
                [i18n('sheet-accuracy'), game.accuracyOf(q)],
                [i18n('sheet-defense'), game.defenseOf(q)],
                // (By damage type: see Damage.js)
                [i18n('sheet-damage'), game.damageParts(q).map(d => i18n('sheet-damage-type', formatRange([d.min, d.max]),
                    pkg.Damage.namesOf(d.type).name)).join(' + ') || '0'],
                [i18n('sheet-penetration'), pkg.Damage.describe(game.penetrationOf(q)) || '0'],
                [i18n('sheet-armor'), pkg.Damage.describe(game.armorOf(q)) || '0'],
                [i18n('sheet-resistance'), pkg.Damage.describe(game.resistanceOf(q)) || '0']
            ],
            skills:skillRows,
            traits:traitRows
        };
    
    /*  Piece q's rows of what ('info', 'combat', 'skills' or 'traits'): each worked out only
        when its page shows. */
    pkg.describePiece = (q, what) => SHEET_ROWS[what](q);
})(hc);
