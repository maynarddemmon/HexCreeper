# Balance notes
- See [PLAYTESTS.md](../PLAYTESTS.md) for play sessions.
- **The combat simulator** (`js/hc/dev/Simulate.js`, `npm run sim`; see the README): a hero of any species and background (its gear: `species`, `background`, `stats`; `--species`, `--background`, `--stat`; or gear for its level, `items`, `--items`), played by a simple bot that strikes next to it, else reaches, shoots or throws (not its weapon) for the most expected damage, else closes in, against groups from a map's challenge tiers, or named, in an open arena with the map's rules and enemy AI. It can give the hero a swarm (`swarm`, `--swarm n`: pieces linked to it, the bot playing each), scatter loose stone, mud and stream round the arena (`terrain:'mixed'`, `--terrain mixed`), change the enemy AI's attrs (`ai`, `--ai name=value`), have the hero hold its ground, never stepping (`hold`, `--hold`: Maynard, 12-13, for how readily the enemies come on), and times the enemies' turns (`aiMs`, a turn on average); it counts attacks from range both ways (`shots`, `theirShots`, a fight) and the turn of the enemies' first attack (`theirFirst`, on average).
- First run (2026-11-24, caverns, level 1, 100 fights a tier): tier 0 (goblins) 98% won with 77% HP left; tier 3 88%; tier 5 86%; tier 7 (trios coming in) 60%; tier 9 33%; tier 13 11%; tier 17 1%. Hit rates were about 45% both ways.
- Footing and flanking in the AI (2026-11-28; level 3, a swarm of 2, mixed terrain, 60 fights each, before and after): a goblin trio wins 18–20% either way; a goblin pack hits 70% instead of 62% (flanking), killing in 12 turns instead of 13.6. Varying `flankSetup`, `footing`, `exposeHit` and `expose` (80 and 200 fights) moved little beyond the noise against the simple bot, so the defaults stand.
- (Earlier, with both grids.) With the planning AI, a simulated bot that places pieces whenever it can and attacks with every piece that can, but never moves otherwise, lasted a median 11 turns on squares (1 of 10 runs reached the 400-turn cap) and 26 on hexes (none reached it).
- With the old AI, where squads moved as one block, the same bot had 1–2 of 10 runs on squares and 3 of 8 on hexes holding out forever (the **turtling** problem: a stationary rank-4 swarm fed on squads that arrived piecemeal). Patience in the planning AI largely fixes this.
- AI tuning sweep against a wall of pieces over 12 turns: caution 6 → squads brawl (ending exposed 11 of 12 turns); caution 10–15 → a safe strike on 3 turns and exposed on only 3; caution ≥ 9 without patience → squads never commit.
- (Before subtypes.) Heal value rewarded exploring, so the explored interior became less rewarding; harm tiles you'd walked into were gone, but the ones you'd avoided stayed.
- **Depth (2026-12-24, with loot by depth in).** Levels on arrival were worked out from each map's caverns and tunnels (3 seeds), its spawn chances and table, the enemies' XP (85% of it) and its goals', going into half of every map, elemental ones too: about 3 at the first ice map, 7 at the first basalt, 11 at the first fire, 13 at the first obsidian, 17 at the first eolian, 18 at the last. (Into all of every map: 14 by the basalt, 22 by the end.) Then 40 fights a map, alone, on open ground, in gear such as the map's chests give:
  - Upper Caverns to the ice: 92–100% won. Lower Caverns 70%, Basalt 1 and 2 72% and 65%: nearly all the losses are goblin packs and hordes.
  - **A goblin horde (29 goblins) is never beaten** at level 6 or level 10, where an orc band (the same tier) always is, with nearly all HP left.
  - From the third basalt map on, 90–100%, and **the crystal, eolian and wind caves 100% with 92–100% HP left**, even in a chain shirt with a plain long sword at level 16. Enemies' levels are their kind's (an orc's, an ogre's), whatever the depth, and most tables end at challenge 21 to 24, which is passed by the second basalt map.
  - With those enemies' levels raised (level 16, shock orc warband, 16 fights): +4, 100% won with 77% HP left in found gear and 52% in a chain shirt; +8, 100% (60%) and 31%; +12, 100% (52%) and 6%.
- **The balance pass (2026-12-25, Maynard: an ordinary fight is won "nearly always but hurt").** Measured with a plain swordsman as he'd be at each level (`HERO`: 4 stat points and one a level; a short sword and leather at 1, a long sword, chain shirt, iron helm and shield by 7, fine and masterwork things from 10), from full HP, in the open, against what each map really spawns at the level he'd get there (into 60% of the main path's maps; the elemental ones skipped). Won, and HP left:

  | Map | Level | Before | After |
  |---|---|---|---|
  | Deep Caverns | 5 | 61%, 58% | 100%, 81% |
  | Basalt 1, 2, 3 | 7, 9, 11 | 69%, 65%, 82%; about 50% | 100%, 100%, 95%; about 77% |
  | Obsidian 1, 2, 3 | 12, 14, 16 | 91%, 100%, 98%; 76 to 93% | 100%; 66, 75, 77% |
  | Eolian 1, 2, 3 | 17, 18, 19 | 100%; 98 to 100% | 100%; 78, 84, 84% |

  - **Armor** decides it: a chain shirt, helm and shield stop 8 of each blow, so most small things only hurt with a critical. Raised levels work because they bring strength, not only HP.
  - **Goblin and hobgoblin reavers had greatswords** by accident: since creatures equip the best they carry (12-12), a reaver of str 14 or more swung its background's. Goblins' are back to short swords (str 11), hobgoblins' to long swords (str 13); orc reavers keep theirs. This was most of why packs and hordes were so hard.
  - **The level at which each is won nearly always, with half to three quarters of your HP left**: goblin pair, reaver, kobold pack 1; trio, bombers, skirmishers, orc 3; pack, orc band 5; hobgoblin line, ogre 7; ogre band 8; orc warband 11; goblin horde (29) 13. The tables follow it. One level more on a warband is about 10% less HP left.
  - Doing every map, elemental ones too, he's a few levels higher (20 or 21 at the end): 100% everywhere, with 65 to 94% left.
  - Someone behind on gear (a long sword, chain shirt and iron helm to the end) won 76 to 89% from the first basalt map to the third, and about 60 to 75% after (measured with the eolian a level higher).
  - The bot's archer does badly from the Deep Caverns on (it stands and clubs with its bow once something's next to it), so nothing here is measured for archers.
  - The simulator's "HP left" was of the max HP a hero's critical wounds left him, so it said too much before this (here and above); it's of his whole max HP now.
- **Skills cost more, the higher they are (2026-12-28, Maynard: `skillLevelXp` 1.25, was 1.08).** At level 7 he had Long Blades 24 from XP, 47 in all: he puts most of his XP in one skill, which nothing here had measured, the simulator's hero sharing its out evenly. So: a mountain dwarf reaver, greatsword, chain and helm (better with depth), alone, 75% of his XP in Long Blades, 30 fights each. All but the odd one won either way; his skill's value, and HP left:

  | Level | Against | Value before, after | HP left before, after |
  |---|---|---|---|
  | 7 | goblin pack | 44, 35 | 92%, 86% |
  | 7 | hobgoblin line | 44, 35 | 89%, 84% |
  | 10 | orc warband | 57, 40 | 84%, 77% |
  | 14 | orc warband (Obsidian) | 74, 47 | 94%, 88% |
  | 19 | wind orc warflight | 91, 53 | 93%, 85% |

  - It's a small change to a fight: he hits less, but he already hit nearly always, the enemies' skills come down too (less, theirs being lower), and armor, HP and strength count for more. What it does is stop skills running away from everything else. `20 * 1.2 ^ level`, `30 * 1.15` and `53 * 1.08` come to 12 or so at his XP too, and fight the same; this one leaves the first few levels as they were.
  - He wins nearly everything with most of his HP left, before and after, at these levels: the depths are easy for a fighter built like this, before he has a follower.
