# Settings
Values that stand in for defaults come in three kinds (`model/Settings.js`, `model/map/MapComponent.js`):
- **Preferences** are the player's, for the whole app: shown in Settings (the gear in the header), saved in the browser (`hc.prefs`, `{id:value}`, only those changed from the default), never set by a map, and not in a map's brief. Under **Your pieces**: **Auto-eat** and **Auto-drink** (`autoEat` 40, `autoDrink` 30, %, 0 to 75: see [Needs](needs.md)). The rest are under **Display**: **Animate pieces** (on; `ANIM.on`): off, nothing is animated and the enemies' turn shows at once; **Animation speed** (100%; `ANIM.speed`; see [UI](ui.md)); **Show the combat log** (on; `COMBAT_LOG`); **Shadows** (on; `SHADOW.on`, see [UI](ui.md)); **Darkness of the caves** (100%; `DARKNESS`, see [The board in WebGL](webgl-board.md)); **Bubbles on running water** (on; `BUBBLES.on`, see [What's spilled on a cell](ui.md)); and **Follow margin** (30; `FOLLOW_MARGIN`): how near the edge your core gets before the board follows it, in % of the way from the edge to the middle (see [Camera](ui.md)).
- **Map rules** are gameplay values that the `rules` of the map a game starts in can set, for the whole game; anything it doesn't set is at its default. `RULES` (`model/Settings.js`) declares them (type, range); their defaults are in `data/rules.json5`'s `rules`, and only there (not `hc.cfg`), to tune them in one place. A game has all of them in its `rules` (`game.rules`, the same object as every map's `game.gameMap.rules`: `{id:value}`, made when it starts, from its first map's rules over the defaults), reads them only from there, and saves them once (a save from before, each map's: the first listed's are the game's). A map reached from the first doesn't have its own (Maynard, 12-11): its file's are left out, with a warning. A formula rule's variables (the names it can use) are declared with it in `RULES`, and only there; the code works one out by its id, giving values for them: `game.rule('wearChance', {chance, hard, own, solid, tool})` (the current map's; `ruleTable` for a formula for each stat; `settings.evaluateRule(rules, id, values)` for any rules). An id that isn't a formula rule's throws (a mistake in the code).
- **Component attrs** tune a map's tile and spawn generators and its enemy AI; their defaults are in each component class (`ATTRS`), and a map's `tileGenerator` / `spawnGenerator` / `enemyAI` give values for them.

Rules and attrs are never shown to the player: they're tuned in `data/rules.json5`, or by a map for some special effect of its own. Numbers are rounded and clamped to their range, choices must be one of their options, and anything else is skipped with a warning. Fog of war isn't one: see [Fog of war](fog-of-war.md).

**Map rules** (`RULES`, read from `game.gameMap.rules`): their defaults, and what each does, are in `data/rules.json5` (not repeated here, so they're only in one place).

**Tile generator "proximity"** (`ProximityTileGenerator.ATTRS`):

| Attr | Default |
|---|---|
| `quadRadius` | 5 |
| `healPerQuad` / `harmPerQuad` | 1 / 1 |
| `goldChance` (% of heal tiles that are a pile of gold on the ground instead) | 10 |
| `goldMin` / `goldMax` (gold coins in a pile) | 10 / 30 |
| `healType` / `harmType` (`''`: none; a heal's place then has only its chance of gold) | heal / harm (every map's file: none, with puffballs among its features instead) |
| `featureFrequency` (per 1000 cells) / `featureTable` | 5 / barricade |
| `doorChance` (% of solid walls' gaps with doors) / `doorTable` | 30 / wooden_door |
| `wallChance` (% of quadrant borders that are walls) | 50 |
| `wallHoleChance` (% of walls made of holes) | 25 |
| `doorMin` / `doorMax` (door width) | 1 / 2 |
| `solidMin` / `solidMax` (walls per quadrant) | 0 / 5 |
| `holeMin` / `holeMax` (holes per quadrant) | 0 / 3 |
| `surfaceMin` / `surfaceMax` / `surfaceType` (a clump of a surface per quadrant) | 0 / 0 / mud |
| `baseSolid` / `baseMix` (plain ground: its column, and the surface mix on it) | stone_wall / none |
| `bottom` / `ceiling` (the map's frame, in meters: see [Terrain](tiles.md)) | −6.3 / 6.3 |
| `reliefHeight` / `reliefScale` (relief: the most open ground rises or sinks, in meters; about how many cells apart its rises are: see [Heights](tiles.md)) | 0 / 10 (Endless Play and Open Ground: 1.5 / 10) |
| `wallSolid` / `clumpSolid` | stone_wall (granite, DR 13, 30 HP) / boulder (basalt, DR 8, 12 HP) |
| `wallFixture` (a feature walls are made of instead, on open ground) | none (the Hedge Maze: hedge) |
| `wallHole` / `clumpHole` | chasm / pit |

**Tile generator "caverns"** (`CavernsTileGenerator.ATTRS`; see [Caverns](caverns.md)):

| Attr | Default |
|---|---|
| `cavernSizeMin` / `cavernSizeMax` (cells) | 60 / 200 |
| `tunnelWidthMin` / `tunnelWidthMax` (cells) | 2 / 3 |
| `tangle` (how much tunnels wind) | 40 |
| `crowding` (how closely caverns are packed: 100 overlaps them) | 0 |
| `maxSize` (open cells; 0: no limit; all of it made at the start) / `sprawl` | 0 / 0 |
| `loops` (% chance of a tunnel between neighbors, on top of the ones joining them all) | 30 |
| `junctionChance` (% of sites with no cavern) | 20 |
| `cavernDeadEndSchema` / `cavernDeadEndFactor` | random / 33 |
| `tunnelDeadEndSchema` / `tunnelDeadEndFactor` | random / 33 |
| `deadEndTable` (how dead-end tunnels end) | simple 2, lasso 1, fork 1, knot 1 |
| `cavernLoopChance` (% of caverns with a tunnel back into themselves) | 15 |
| `cavernJoinChance` (% of tunnels between caverns that join them directly instead) | 15 |
| `stalagmiteFrequency` / `holeFrequency` (per 1000 cavern cells) | 50 / 15 |
| `surfaceFrequency` (patches of a surface per 1000 cells) / `surfaceSizeMin` / `surfaceSizeMax` (radius) | 8 / 0 / 2 |
| `surfaceTable` (surface mixes) / `baseSolid` / `baseMix` | loose_stone 2, mud 1, pool 1 (the Caverns map: loose_stone 8, mud 4, pool 4, brine_pool, brackish_pool, slime_pool, oil_pool, tar_pool, blood_pool 1 each) / cave_rock / none (the Ice Caverns: frost) |
| `doorChance` (% of the places tunnels leave caverns with a doorway) / `doorTable` | 15 / wooden_door |
| `healFrequency` / `harmFrequency` / `goldFrequency` / `featureFrequency` (per 1000 open cells; gold, piles on the ground; features only on cavern floor off the paths) | 4 / 4 / 2 / 5 |
| `goldMin` / `goldMax` (gold coins in a pile) | 10 / 30 |
| `holeTable` / `healTable` / `harmTable` / `featureTable` | pit 6, chasm 3, sinkhole 1 (the Caverns map: pit 6, sinkhole 1; its lava pools are in its `surfaceTable`) / heal / harm / barricade (the caverns maps set `healFrequency` and `harmFrequency` 0, with puffballs among their features instead) |
| `collapseChance` (% of tunnels blocked by rubble; never a stream's) | 0 |
| `streams` (with a `maxSize`: see [Streams](caverns.md)) | none (the Caverns and Lower Caverns: one of water; the Ice Caverns: two frozen) |
| `rockSolid` / `rubbleSolid` | cave_rock / rubble |
| `stalagmiteFixture` (a feature fixture) | stalagmite (the ice caverns: ice_spike) |
| `bottom` / `ceiling` (the map's frame, in meters: see [Terrain](tiles.md)) | −6.3 / 6.3 |
| `lakeChance` / `lakeMix` / `lakeDrop` / `lakeShore` / `lakeIslands` (lakes, with a `maxSize`: see [Caverns](caverns.md)) | 0 (none) / pool / 0.3 m / 50% / 15% |
| `reliefHeight` / `reliefRoughness` (relief: the most a site's level is above or below 0, and how much open ground undulates on it, in meters: see [Heights](tiles.md)) | 0 / 0 (the Caverns and Ice Caverns: 2 / 0.3) |

**Tile generator "passages"** (`PassagesTileGenerator.ATTRS`; see [Map components](map-components.md)): `maxSize` (1,800); `stretchMin` / `stretchMax` (16 / 27), `tubesMin` / `tubesMax` (2 / 5), `tubeLengthMin` / `tubeLengthMax` (9 / 21), `tubeWidthMax` (4: a main one's; the rest one less); `chasmSpacingMin` / `chasmSpacingMax` (17 / 30), `chasmHole` (chasm), `bridgeChance` (33%), `brokenBridges` (3), `jumpsMin` (4), `bridgeTable`, `brokenBridgeTable`; `crystalFrequency` (30 per 1,000 cells) and `crystalTable`; `surfaceFrequency` (8), `surfaceSizeMin` / `surfaceSizeMax` (0 / 1), `surfaceTable`; `featureFrequency` (3), `featureTable`, `goldFrequency` (2), `goldMin` / `goldMax` (10 / 30), `deadEndTable`; `baseSolid`, `baseMix`, `rockSolid`, `paneSolid`, `bottom` / `ceiling`, `reliefHeight` (0), as the others'.

**Tile generator "layout"** (`LayoutTileGenerator.ATTRS`; see [Map components](map-components.md)): `baseSolid` (earth), `baseMix` (none), `bottom` / `ceiling` (−6.3 / 6.3), as the others'. What it lays is its file's `layout` and `streams`.

**Spawn generator "none"**: no attrs, no enemies.

**Spawn generator "proximity"** (`ProximitySpawnGenerator.ATTRS`):

| Attr | Default |
|---|---|
| `spawnEvery` (a wave every N turns) | 3 |
| `pBase` (enemies per wave at level 1) | 1 |
| `pPerLevel` (+ enemies per wave per level) | 2 |
| `pSquadExtra` (largest squad = level +) | 1 |
| `maxSquad` (but no larger than) | 16 |
| `pTime` (+1 enemy per wave every N turns; 0 = off) | 0 |
| `initial` (enemies at start) | 3 |
| `minDist` / `maxDist` (spawn distance) | 6 / 9 |

**Enemy AI "squad"** (`SquadAI.ATTRS`; see [Enemy AI](enemy-ai.md)):

| Attr | Default |
|---|---|
| `planRange` (squads this near plan their turn; farther ones march) | 6 |
| `beam` (plans kept per search step) | 12 |
| `hit` / `coreHit` (per HP of expected damage; extra for the core) | 10 / 15 |
| `killPer` / `coreKill` (per piece destroyed; the core; times the chance) | 6 / 1000 |
| `expose` (caution; 0 = reckless) | 12 |
| `patience` (turns) | 2 |
| `fight` (caution once a squad is fighting: see [Fight or flight](enemy-ai.md)) | 0.25 |
| `morale` (% of its band's HP below which a squad flees, if worse off than your pieces near it; 0 = never; an enemy profile's `morale` in place of it) | 20 |
| `poise` (ending 2 steps away) | 1 |
| `approach` (per step farther out) | 0.5 |
| `jump` (cost of a jump) | 0.5 |
| `climbFail` (cost of failing a climb, times the chance; going down, the fall's HP at `exposeHit` too) | 1 |
| `jumpClose` (no planned jumps this close) | 1 |
| `standoff` (share of a strike from out of reach next turn) | 0.5 |
| `throwWeapon` (cost of throwing its weapon) | 20 |
| `throwFlask` (cost of throwing a flask that splashes: a bomb) | 5 |
| `pickup` / `rearm` (per missile picked up, up to 5; more if it ran out) | 1 / 10 |
| `scavenge` (hexes a piece that ran out goes after missiles) | 8 |
| `harm` (per HP a squad piece can be expected to lose to where it steps or ends its turn, or to its own bombs; on routes, `harm / approach` steps) | 3 |
