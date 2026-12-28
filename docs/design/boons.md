# Boons
(Maynard, 12-25; `model/Boons.js`, a module in Game: `boonsGiven`, `boonSize`, `boonRange`, `boonOf`, `boonsHad`.) What a hierarchy is for: a leader's **backgrounds** do something for every piece linked below it, however far down, that's near enough. Both sides alike.
- **A background's `boon`** (`data/entities.json5`; any trait can have one: `parseBoon`): `{skills:{id:n}, untrained, damage, hp, xp, share, traits:[ids]}`.
  - `skills`: added to those skills' levels (`Skills.skillLevel`, so to hit, and whatever else goes by the skill); with `untrained`, they can be used untrained too (`canUseSkill`).
  - `damage`: added to any attack's damage (melee, thrown, shot or its own: `Combat.damageParts`).
  - `hp`: added to max HP (`Vitals.baseMaxHpOf`), and gone when out of range, which never kills by itself. Kept on the piece (`boonHp`, saved), brought up to date by `settleBoons` when pieces move or links change, and each turn.
  - `xp`: % more XP than it earns. `share`: % of what it earns that the leader gets too.
  - `traits` (Maynard, 12-27): lent while in range (`traitsWith`), flat, not times the size, and once however many lend it or if it has it itself. What's asked for as it's done is lent (`Traits.traitsWith`); a trait's stats, items, skills and the rest aren't.
- **As they are** (Maynard, 12-27): each background lends the trait it starts with (see [Traits](traits.md)), but the denizen (damage 1: every enemy is one), the adventurer (a 5% share) and the scholar (none yet: some knowledge, to come). Before, most gave 1 to a skill.
- **Size**: each (but `traits`) is times the leader's `boonSize` *(rule, `1 + max(0, floor((cha - 10) / 2))`)*: 1 to charisma 11, 2 at 12, 3 at 14, 5 at 18. Its charisma as it is now, needs, drink and all.
- **Further**: a leader's own `boonReach` (Commander: 2) adds to its range.
- **Range**: `boonRange` *(rule, `1 + rank + max(0, floor((cha - 10) / 2))`)* hexes, straight from the leader to each it leads, not link by link: one out of its own leader's range may be in its leader's leader's. [Rank](rank.md) is how it's organized.
- **Several leaders**: of the same boon a piece has the best; different ones all count. The one at the top has none (but an adventurer's share). Every adventurer above gets its own share, of what was earned, not of another's share.
- **The enemies plan with them** (`SquadAI.planSquad`, `boonsIn`): a strike's worth goes by the boons the striker would have where the plan has it and its leaders. (Strikes from further off go by where they stand now.)
- **Shown**: a link is strong while the piece is in its leader's range, faint when it isn't, and not drawn past 5 hexes more (`Render`: `LINK_STRONG`, `LINK_FAR`; `--link-faint` and the like); a dashed line shows how far the selected piece's boons reach, if it leads any, and its leader's; the character sheet's **Boons given** (as you create a character too), **Boon range** and **Boons had**; pointing at an enemy says what it has from its leaders, and what it gives those it leads.
- The tests play without them (`boonSize` 0 in tests/test-rules.json5); `boons.spec` has the data's.
