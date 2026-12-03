# HexCreeper — changelog

What changed when, newest first, and what it replaced. [DESIGN.md](DESIGN.md) says how the game is now; this is where the history lives.

## 2026-12-03
- **Teleporters can carry a tree** (`"carries":"tree"`: `Movement.teleportStep`): the piece and everything linked below it go, each coming out where it was from the piece (as near as it can, on a cell none of the others has: `teleporters.landing`); its link above breaks, and so does any link to one that couldn't land, or now too long (`linkRange`). The log says how many went with it.
- **Maps a game starts in** (`"origin":true` in `data/init.json5`: Endless Play, Open Ground, The Warrens, Hedge Maze and Caverns): only those are listed in the Maps dialog; the rest (the Ice Caverns) are reached from them. `?testing=true` in the page's address (`hc.cfg.TESTING`) lists every map, to try out one that takes a while to reach. Maps have no `"number"` now (`map-numbered` is gone). The Empty Caverns, Empty Ice Caverns and Bridge Test maps are gone (and their tests).
- **The info panel shows the selected piece's map's goals**, and the other maps' only with the new preference **Show the goals of maps the selected piece isn't on** (`OTHER_MAPS_GOALS`, off by default).
- **S recenters while Go to or Explore is going**, without stopping it.
- **Smaller saves** (`Saving.js`: `packTiles`, `unpackTiles`, `packKeys`): a map's tiles are saved as their types (each kind and subtype once), their cells' keys in order, each as the difference from the one before, each tile's type, and only what differs from a new tile (a solid's hp, anything else on it); its seen cells as keys the same way. A Caverns game with the Ice Caverns bridged went from about 1.3 MB to about 70 KB, well inside what the browser keeps (save format 25).
- **A cell's key is a number** (`hc.cellKey(x, y)`, x × 2^20 + y, and `hc.keyCell(k)`; `Game.key`): what's on the world's cells, sight, bridges' and teleporters' cells and the view's cells drawn through bridges are kept by it, rather than by "x,y" text, which took making, hashing and collecting every time (drawing alone looked up every cell on the screen by it each frame). A generator's own cells (from its map's (0,0)) are its own business. Saves keep seen cells as numbers (save format 24).
- **The info panel and header set their text only when it changes** (`App.js`: `setText`, `setTextColor`; `HudBar.show`, `HudLine.update`, `LabeledValue.update`): they're asked each frame, and setting text makes the browser lay the page out again (about 5% of the time exploring).
- **Formulas are made into JavaScript** (`Attrs.js`: `compile`): parsed and checked as before, then made into the same expression as a JavaScript function, once, rather than a tree of small functions called each time. Working out the rules' formulas was about a sixth of the enemies' turn.
- **`World.version`**: a number that changes whenever what may change what's seen does (a tile or fixture set, deleted or cleared: `GameMap.Fixed`'s `changed`; a fixture's state: `actOnFixture`; bridges joined), never the same as another world's. Sight (`cellsInSight`, `seenThrough`) keys on it rather than on the tile count, which missed a tile replaced by another (a solid broken into floor), and the seven hand-made resets of `_sightKey` are gone.
- **Quicker turns and enemy turns** (profiled: a turn exploring the Caverns about 4.2 → 2.5 ms; the enemies' turn about 25 to 40% less): what your pieces see is no longer worked out again each time the game goes from map to map in a turn (`Sight.cellsInSight`'s key no longer has the current map's id: it was worked out about four times a turn with the Ice Caverns bridged); `canSee` is given how far the piece sees, rather than working it out for every cell (`visionOf` was called some 2,500 times a turn); and `Combat.damageOdds` works out how likely each roll is once for each damage range and `damageRoll` rule (`ROLL_ODDS`), then takes off the armor, rather than evaluating the rule 3,600 times each time the AI weighs a hit.
- **A map's generators go through its `MapCells`** (`model/MapCells.js`: `GameMap.mapCells`, `this.mapCells` in each component): one object takes and gives the map's own cells and finds or puts what's there in the world, so the tile and spawn generators no longer convert between the two themselves (`MapComponent.at`, `wkey`, `local`, `isMine` and `origin` are gone; so is `GameMap.at`, for `mapCells.at`). An eslint rule makes asking the game about a cell (`game.pieceAt`, `game.gameMap`, `game.key`...) an error in the generators. Nothing they make changes.
- **One world for every map in play** (`GameMap.js`: `World`; `Game.world`, `mapAt`, `placed`, `nearMaps`, `nearPieces`): the maps are side by side in one world, the map in slot n with its cell (0,0) at (n × `MAP_SPACING`, 65,536, 0), and what's on every cell (tiles, fixtures, ground, the board, seen cells, every map's bridges and teleporters) is in one store, looked up the same wherever it is. A level bridge to another map is joined to its real twin there (`Bridges.join`), so it's a bridge as on one map, with no special case. Replaces the frames of 2026-12-02 (the bands each map bridged to the current one was moved into, the virtual twins, the routed lookups and their proxies, the animation moved between frames, drawing's `far`; `Game.BAND`, `setCurrent`, `enterFrame`, `leaveFrame`, `settle`, `framePieces`, `frameShift`, `frameBands`, `Animation.animInFrame`, `GameMap.foreignKey`, `Bridges.joined`, `joinRemote`, `remote`): nothing moves when the current map changes. A teleporter seen across a bridge to another map now works (it was a wall). `WORLD_LIMIT` is 25,000 (was 1,000,000): a map reaches that far from its (0,0) each way. A map's file and its generators go by its own cells, from its (0,0) (`MapComponent.at`, `wkey`, `local`, `isMine`), so it's laid out the same wherever it is in the world; goals' `coreX`, `coreY`, `coreDist` and `dist` too. Drawing looks up what's on the cells on screen, not every tile in the map. The golden path is drawn for the current map and those bridged to it, and a step into a map through a bridge starts at the cell it came from (`Game.extendCorePath`), so it's drawn through it. `Sight.seenThrough`'s `via` is by bridge (was by id). The proximity spawner spawns round your core only in its map. Saves: each map with its slot, what's on its cells where it is in the world (save format 23).

## 2026-12-02
- **Fixed: what happens across a level bridge to another map is animated**: the other map's turn (its enemies' moves, attacks, effects: `Game.withMap` leaves animation on for a map bridged to the one shown, `Game.shows`), and anything playing when the frame changes (your piece stepping through). Effects and moves are kept with the frame they were made in (`bands`: `Game.frameBands`) and moved into the current one when drawn (`Animation.animInFrame`, `Game.toFrame`); before, they were dropped as another map's.
- **Fixed: throws and shots across a level bridge to another map**: a solid or fixture there is a target, and what lands there is left on that map's ground. What's got from another map's cell (a tile, fixture or ground) is as seen from here, its x and y in the band (`GameMap.Fixed`: a proxy, the same one each time), and what's put there is moved back (before, a solid's or the ground's own coordinates were taken for here, and ground made from here kept the band's).
- **Fixed: through a level bridge to another map, the other map is drawn** (its tiles, fixtures, teleporters, ground and base floor, moved into its band: `Render.drawBoard`'s `far`), not this map's base floor with the other's fog.
- **Everything crosses level bridges to other maps** (`Game` frames): while a map is current, each map bridged to it is laid beside it in a band of coordinates of its own, its pieces moved there and each bridge given a twin in it, so the bridge works as one within a map does: group moves (links hold), Go to, shots and attacks, sight and drawing, and enemies there see and go after your pieces across. A piece that ends a move in a band is that map's; each map's turn is its own pieces'. Saved out of the frame. Off-screen arrows only for what's drawn here (an enemy across was pointed at 4,000,000 cells off). `Movement.bridgeStep`, `Sight.seenAcross` and `View.remoteCells` are gone.
- **Level bridges to other maps** (seamless travel and sight): a bridge `{"id", "at":{"place"}, "length", "face", "to":{"map", "place"}}`, declared on one side; each map's generator makes room for its row at its place (the caverns generator: out in the rock past the place's cavern, with a way in), and the two are joined once both maps are in play (`remote`). A map bridged to a live one is made at once and is live. A step by your piece through the face goes to the other map, in front of the twin, and the camera moves by the offset, so the board looks as it did; its links break (for now). What your pieces see through it is seen on the other map, drawn through the bridge, and made there. Enemies, shots and links don't cross yet. The Caverns have a bridge to the Ice Caverns off their deepest caverns.
- **Maps in play, shown**: the info panel shows the current map's own seed, and the goals of the other maps in play after its map's name, muted; going into another map shows its name over the piece and logs it.
- **Down to the Ice Caverns**: the Caverns' way down (`way_down`, at `downstairs`, off till you turn it on) goes to the Ice Caverns' `entry`, a place in their start cavern, where their way up (`way_up`, always on) goes back beside it. `Maps.loadMap`'s `linked` isn't enumerable, so a map def with it can be saved.
- **Several maps in play** (`Game.maps`): a teleporter with `"to":{"map":...}` takes a piece of yours to another map, made the first time (from its own seed: `GameMap.seed`), with the maps a map may go to loaded with it (`Maps.loadMap`: `linked`; `Game.mapDefs`). Each piece is in one map; the current map is the selected piece's, and selecting one in another (Tab goes through every map's) shows its map. Every map with a piece of yours in it has its turn; one without stands still. Nothing in a map that isn't shown is animated. Saved: every map in play, the map the game began in and the maps it may go to (save format 22).
- **Places**: a map's tile generator can pick named cells, `"places"` in its `tileGenerator` (`TileGenerator.parsePlaces`, `placeOf`). The caverns generator's: `{"cavern":"start"}`, or `{"cavern":"next", "when":"size >= 1000"}` (with a `maxSize`: the first cavern added once its expression over `size` and `caverns` is true), the cell nearest the cavern's centre on one of `floors`. Picked from the seed as the network grows, and saved. **Teleporters at and to places**: `"at":{"place"}`, `"to":{"place"}`; one at a place appears, its cell cleared, once the place is picked (`GameMap.placeFound`, `placeWaiting`).
- **Goals**: `"ends"` (default false) says whether one can end the game: a map is won or lost only by those that do (Open Ground, Warrens and Hedge Maze say so, and play as before). A goal's `"xp"` goes to your core the first time it's met (`rewarded`, saved). New values `teleportersFound` and `teleportersOn`. Save format 21.
- **The Caverns map** is now 2000 open cells (`maxSize`), with a switchable teleporter, off, in the first cavern past 1000 cells (to the start cavern, for now), and a goal, The Way Down: turn it on, for 25 xp.
- **Switchable teleporters**: `"switchable":true` in a map file lets a piece of yours next to one turn it on and off with Use, for an action (`"on":false` starts it off); off, it's a wall. The rest are always on, with no actions. Saved (`teleportersOn`; save format 20). An active teleporter's rings turn slowly, each the other way (with moves animated; redrawn at most every 50 ms while one's on screen); an off one is dim and still. The Bridge Test map's `west` teleporter is switchable, off.
- **Teleporters** (`model/Teleporters.js`): a map file's `"teleporters"`, each `{"id", "at":[x, y], "to":{"at":[x, y]} or {"teleporter"}, "carries":"alone"}`. A step by a piece of yours into one sends it, alone (its links broken), to the destination cell if it's free, else the nearest free cell round it, ring by ring (to 3), each from the way it stepped (so two pointing at each other make a door, and they don't chain); with nowhere free, it's a wall. One step's points; the map is made there first; the camera cuts to it. Nothing stands on, lands on or is made on a teleporter's cell (`GameMap.Fixed`, `stampFixed`, was `stampBridges`); to enemies, Go to, Explore and throws it's a wall. Drawn as rings on a tinted hex. The Bridge Test map has three.
- **Selecting a piece where it is** (panned over the bridge to it) no longer moves the camera by the bridge's offset: only one drawn through a bridge, whose own place is off the screen or has the other side drawn over it, does (`View.reframe`).
- **The camera is on the selected piece's side of level bridges**: selecting a piece drawn through a bridge (or your core again) moves the camera by the bridge's offset, at once, so the board looks the same, but the piece is drawn where it is and what's drawn through bridges, its range and menus are as seen from it (`View.reframe`; was your core only, when it went through: `Movement._noteCrossing` and `takeCoreCrossing` are gone). Stopped by enemies seen through a bridge, the view frames them where they're seen.
- **Links across level bridges** are measured the same both ways (`bridges.route`: the way through a face must go through it both ways; the faces are staggered half a cell, so near their ends a line could cross one way and not back). A piece could go a few steps through near a face's end and round the twin's end, out of range of what it's linked to by the way back, and leave it behind with a link that couldn't be drawn; now that's out of range, so what it's linked to is dragged after it. Sight and shots through bridges are the same both ways too.
- **The link range round a piece by a level bridge** (and a hovered fixture's area) goes through the bridge, drawn on both sides of it with no edge along the face, instead of stopping at it (`View.regionCells`: steps through bridges).
- **The map is made through level bridges**: tiles are made where your pieces could see through a bridge before they go through it (`Sight.lookouts`, from where each would be on the twin's side; both tile generators), and an enemy isn't spawned within `SPAWN_CLEAR` of your pieces through a bridge either. **The golden path through a bridge** is drawn from each end, meeting at the face, instead of a gap.
- **Menus for a piece seen through a level bridge** (its menu, Use's and Throw's) open beside where it's drawn, not where it is (`View.shownAt`). **Placing across a bridge**: the would-be link no longer stretches across the map; it's drawn from each end through the bridge, as a piece's link is.
- **Bars and effect icons by a level bridge's face** are no longer clipped by what's drawn through it (`Render.drawOverlays`: drawn last, where each piece shows).
- **Moves through a level bridge** are drawn over everything, sliding from where the cell a piece left is drawn to where the next is (`Render.drawCrossings`), instead of coming out from under the edge of what's drawn through the bridge.
- **Range lines through level bridges**: the selected piece's range lines and attack-mode tint carry on through a bridge in front of it, the tint going by the cells over there (`Terrain.seenAs`). A line that only grazes the corner at the end of a bridge's face no longer counts as going through it.

## 2026-12-01
- **Drawn through level bridges**: what your pieces see through a bridge is drawn behind its face, as if the places met (`Render.drawWindows`: the board drawn again with the camera moved by the bridge's offset, clipped to those cells; `Sight.seenThrough`); the pointer there means the cell over there; links across are drawn through it; moves through it come out of the twin's face; the camera follows your core through one at once. `V.render` is now `drawBoard`, `drawWindows` and `drawIndicators`.
- **Sight and shots through level bridges**: fog of war, the line of fire, reach, throws and shots (yours and the enemies'), heals' and harms' areas go through a joined bridge's face along the straight line (`Terrain.wayTo`, `cellsNear`; `bridges.bestRoute`, `lineCell`, `cellsVia`); a missile through one flies out of the twin's face. Drawing the other side through a bridge is next.
- **Through level bridges**: steps, group steps, Follow, swaps, jumps, links, placing and attaching, flanking, Use, reach (ground, containers, your pieces, auto-collect, drinking), Go to, Explore, formations and the enemies' pathing and planning all go through a joined bridge's face (`Terrain.step`, `neighbours`, `adjacent`, `cellDist`; `Movement.jumpsFrom`). A swarm can be part on each side, linked across. New **Bridge Test** map. Sight, shots and drawing through bridges are next.
- **Level bridges, data and geometry** (`model/Bridges.js`; nothing goes through them yet): a map file's `"bridges"` (a row of the new indestructible, opaque `level_bridge` solid, `dir`, `length`, its portal `face`, and its twin), checked into pairs (same length and axis, facing the other way, `bridgeMinSeparation` (new rule, 40) apart on one map), stamped on the map before its generator runs and kept there (`GameMap.stampBridges`, `GameMap.Tiles`), and where a step through a face comes out (`bridges.cross`). New material `vithrael`.
- **Maps in play** (`model/GameMap.js`): a map's state (its rules, components, tiles, fixtures, ground, board, seen cells, goals' state, golden path and initiative turn) moved off Game onto a `GameMap`, which keeps what the map's file says as `def`; the game keeps the turn, the pieces (each with a `mapId`), ids, combat rolls and decay. `Game.gameMap` is the map in play (was the map's file); the App sets `Game.mapDef` before `reset`. Code reaches a map's state through it (`this.gameMap.tiles`, `this.gameMap.rules`). One map in play for now; this is the groundwork for several (levels of the dungeon, joined by bridges). Save format 19 (`maps`, `piece.mapId`). No change in play.
- **Starting gear, from the simulator** (level 3, tier 5, a dagger hero at 71%, a soldier at 91.5%, a scholar at 47%): new **quarterstaff** (2–6, two-handed) for the scholar (was a dagger) and acolyte (was a club); merchant a short sword (was a dagger); entertainer three daggers (to throw); urchin 3 darts too; soldier no leather armour. Goblins and hobgoblins are no longer urchins (who now throw darts): half the goblins carry a dagger instead. The damage penalty below 10 str stays (DESIGN.md said it didn't exist). The simulator takes `--items`, gear in place of the background's.
- **Simulator**: the hero can be any species and background (`--species`, `--background`, `--stat`), so it can be an archer, a spearman or a thrower; the bot reaches, shoots and throws (not its weapon) when nothing's next to it, by expected damage; rows count attacks from range both ways (`shots`, `their shots`) and say what the hero has.
- **No shots from the dark**: enemies reach, throw and shoot only from cells in your sight (`Attacks.attackOption`), so archers step into view to shoot.
- **Sleep lifts weariness twice as fast once fatigue is above its upper**: `sleepingEffectWeariness` is now `(con / 50) * (fatigue > upperFatigue ? 2 : 1)` (was `con / 50`).
- **Missiles fly**: with animation on, a throw or a shot shows what's thrown or shot flying from the attacker to where it lands, white: an arrow a thin line, a sling stone a dot, a spear a thick line, a dagger a spinning cross, anything else (darts) a spear's line scaled by its weight (`missile` on item kinds; `MISSILE` in hc.js). The hit or miss and its damage show when it lands.
- **Enemies reach, throw and shoot** (`SquadAI`, `Attacks.enemyKits`, `enemyAttack`, `enemyPickUp`): the squad planner plans strikes past the cells next to a piece (a spear or pike's reach, darts, a sling or bow's shot) as it does melee ones, from where the plan has it, with what it has left; a weapon is thrown only once there's nothing else (`throwWeapon`). Pieces with a reach or a shot hold off at range and move for a line of fire (`standoff`; approach counts only the steps past their reach), and a pike strikes from 2 or 3. Enemies pick up the missiles they started with off their cell and next to it (`pickup`, `rearm`), and one that has run out goes after them (`scavenge`). Squads too far to plan (past `planRange`) still plan if one of them can shoot now, or has run out with missiles near. Enemies now get a reach weapon's close accuracy next to their target, as your pieces do. Saved: `piece.missiles`; save format 18.
- **New enemies**: goblin slinger and archer, hobgoblin spearman and pikeman, orc, orc reaver, orc archer and spearman, ogre (with a new great club). **New groups**: goblin skirmishers, hobgoblin line, orc band, orc warband, ogre band. The caverns' and ice caverns' challenge tables bring them in, orcs and ogres at the higher challenges.
- **Floor tiles get grid lines** (ice, loose stone, streams): they no longer run together with their own kind (`Render.sameTerrain` is for solids and holes only), so distance can be judged across them.
- **Range lines**: thicker (3 px), one translucent blue (`--range-line` in index.html) for every increment; the attack-mode tints keep their colours.
- **Slots**: a piece's capacity (stacks) is now its species' `slots` (15 if not given) with its backgrounds' `slotAdj` (urchin, thief +1; farmhand, hermit −1), through the `carryCapacity` rule (now `"slots"`, was `10 + str / 2`); what's equipped takes no slot.
- **Faster drawing**: cell outlines are closed with a line instead of `closePath` (slow in long paths), so `fillCells` fills all its cells as one path; known cells on screen are looked up once a frame into a grid; the grid lines look up a cell's tile only where needed. About 3x quicker zoomed out in the ice caverns.
- **F and T toggle**: F again leaves attack mode, T again leaves throwing; T in attack mode throws, F throwing attacks. **Faster shadows**: the fog is painted back over unknown cells by a solid instead of clipping to every known cell, and none are drawn zoomed out past `shadow.minSize` (12 px a hex).
- **Faster sight checks**: each piece's vision radius is remembered till its level, stats, needs' levels or the rules change (`Sight.visionOf`), so `inSight` costs about a quarter of what it did.
- Shots can target an empty cell too (the ammo lands there); what's thrown or shot into a hole is lost; Space in attack or throw mode ends the turn and stays in the mode.
- **Targeting hexes**: Attack and Throw target any cell in range: an enemy, a fixture with HP, a solid (even one it can't harm), or throwing, an empty cell (it lands there). Solids and fixtures get a hit roll against a new `defence` (fixtures, a formula; solid subtypes, a number; default 0), melee too. What's thrown at a solid lands short of it. F and T are always available for your piece. `Attacks.attackKit` and a sight lookup once per scan keep attack mode quick.
- **Throw** is always offered for your piece: with nothing in range it still shows the range; with nothing to throw it says so. Range lines are fainter and dashed, the attack-mode tint fainter. **Fix**: auto-collect passes over a flagged stack with no room (in a full quiver, say) to the next flagged one.
- **Throw (T)** replaces the throw slot: T (or Throw in the piece menu) offers what the piece carries that it can throw at an enemy now (a menu if more than one), then attack mode throwing it, its range tinted, "Throwing darts" over the piece. The throw slot, Ready, Alt to throw, and the slot's refill are gone; darts have no `slot` (an `equip` without one can't be equipped); a spear can be thrown straight from the hand. F shows "Attacking with …"/"Shooting …" over the piece. Snake and Tree moved to Shift+N and Shift+T. Save format 17 (no `item.slot`).
- **Range on the board**: the selected piece's attack range drawn as a line round each range increment (green to red; pink or purple inside its least range), tinted in attack mode where it's in sight and the line of fire (`Attacks.rangeBands`, `Render.drawRange`). **Rally's cooldown** (rallied) now starts when rallying ends, not with it.
- **UI**: effects with the same icon share one, its tooltip a line for each (the cooldowns' hourglass); Inventory dialog rows lighten under the pointer; the quantity dialog gives the focus back to the Inventory dialog (Esc and the rest work again after it).
- **Vision radius of stats**: `visionRadius` is an expression of a piece's stats (`1 + Math.floor(4 * (wis / 3))`, was 12 for all), each piece seeing as far as its own (`Sight.visionOf`, at least 1); map overrides are expressions too (`"8"`). The tile generators make terrain out to each piece's own vision.
- **Weapons past a hard limit** stay equipped (no more free unequip) but can't be used: no melee, shots or breaking solids and fixtures with them (`Items.isUnusable`); what's to throw past its limits can't be thrown. `unequipMisfits` went.
- **Worn past a hard limit**: armour and the like whose hardMin/hardMax the piece's stats slip past now stays on and weighs `misfitWeight` (new rule, 2) times as much (`Items.carriedWeight`), instead of coming off for free; weapons and what's to throw are still unequipped.
- **Stat requirements for equipment**: `equip.requires` (`{stat:{min, max, hardMin, hardMax}}`, any of the eight, any bound optional). Outside min/max it can be equipped, but each point outside takes `misfitPenalty` (new rule, `-2 * misfit`) from accuracy with it, or for armour and the like from defence (`Attacks.defenceOf`); it shows red in the Inventory dialog and is noted on the character sheet. Outside hardMin/hardMax it can't be equipped (the Equip and Ready buttons say what's needed), and it's unequipped if stats slip there. The sheet's accuracy and defence now include it. Long sword str 12, spear str 11, pike str 13 (hard 10), greatsword str 14 (hard 11), sling dex 11, short bow dex 12. Enemies and starting gear ignore requirements.

## 2026-11-30
- **Auto-collect** (`model/Collect.js`): a stack a piece carries can be flagged (a magnet column in the Inventory dialog); after each action and at the start of the turn, with no enemy in sight, more of its kind on or next to the piece's cell, loose or in a corpse, goes onto it while it has room, for a take each. It never starts a stack. Kinds can start flagged (`"autocollect":true`: gold coins). What your pieces drop or leave is marked `left` and not collected. Explore's gold detour became one for what the piece auto-collects and for corpses it hasn't searched (`exploreGold` went; a piece with no gold no longer detours for gold). Save format 16 (`autocollect`, `left`, `searched` on items).
- **Reach, throws and shots** (your pieces; enemies later): `model/Attacks.js`. Weapons' `equip.attacks` (melee reach and close, thrown, ranged with ammo types), `hands` (two-handed), ammo items (`ammo:{type, damage, penetration}`, category ammo), a **throw** slot (Ready in the Inventory dialog; refilled from what the piece carries after a throw), fixture `cover`, `Sight.lineOfFire`. Attack mode highlights every target in range and line of fire and says how it'd be attacked; Alt throws. New rules: `thrownAccuracy`, `rangedAccuracy`, `thrownDamageBonus`, `rangedDamageBonus`, `throwIncrements`, `rangePenalty`, `pieceInLine`, `ammoBreak`. New items: spear, pike, greatsword, dart, sling, sling stone, short bow, arrow, quiver; soldier starts with a spear (was a short sword), reaver a greatsword (was a dagger), hunter a short bow and quiver of arrows (was a dagger), thief darts too, farmhand a sling and stones (was a club). Save format 15 (`item.slot`).
- **How many**: taking, dropping or transferring some of a stack asks how many (QuantityDialog: from 1 to as many as fit, starting there; ▲/▼, arrow keys, 1 / Half / All); Shift-click moves all that fit, unasked. `Items.moveCount`; the moves take an optional count.
- Fixed: a rest that ended with fatigue at its upper, leaving the piece no other effects, didn't make it restless (`tickEffects` only looked for cooldowns on pieces with effects).
- **Nearby Party**: your pieces next to the one whose Inventory it is show in one grid, each a row (Party Member) with what it carries: take from them or transfer to them (`party:id` holders), not what they have equipped. A move can't take the piece of yours that would carry it past the most it can (into its containers too). What your pieces carry is named in gold.
- **Cooldowns**: after a rest, restless (`restCooldown`, of the turns rested); after a sleep, wakeful (`sleepCooldown`, of the turns slept). Hovering an effect's icon on the board says what it is and how long it has left. The info panel's bars draw a fill narrower than they're tall as a dot.
- A turn doesn't end while anything on the board is still moving (so holding Space can't get the board behind the game; at once with animation off). The piece menu stays open as turns end, and keys for it don't stop the turns going by while all your pieces are down.
- **Rules' defaults only in rules.json5**: `Settings.js`'s `RULES` declares each rule's type and range, no longer a default (the nine only it had moved to rules.json5); `setDefaultRules` warns of any rule rules.json5 hasn't.
- Rallying and Rallied have icons (`heart-pulse`, `hourglass`) and show like any effect (no longer hidden or muted).
- Sleep: nodding off can be called off (acting, being moved or resting wakes it); sleeping, the piece menu has only Character and Inventory, Rest is refused, and HP comes back at `hungerHighHp` a turn (as if hunger were high). A click no longer stops the turns going by while all your pieces are down (a key still does).
- **Weariness and sleep**: fatigue ticking down at or below its upper builds up weariness (`fatigueWeariness` of the tick), a unique max modifier that only sleep lifts. Sleep (Shift+S): nodding off (`nodOffTurns`, 1 to 25 by how tired; rules can see `fatigue`, `lowerFatigue`, `upperFatigue`), then sleeping (`sleepTurns`, `sleepingEffectFatigue`, `sleepingEffectWeariness`); asleep, a piece sees nothing, can't act or be moved, and thirst and hunger tick at `sleepingNeedsFactor`; hurt, roused (Use) or, nodding off, seeing an enemy wakes it. Rest stops at the effective max if that's below the upper. The turns go by by themselves only while all your pieces are down (Rest's own autopilot went). The info panel's bars show a lowered max in a dimmer shade and a raised one in a brighter one.
- **Vitals**: HP and the needs became `NumericStat`s in `piece.vitals` (`Vitals.js`, `NumericStat.js`), all in hundredths: `piece.hp`, `piece.maxHp`, `piece.needs` and `piece.hpCarry` went (HP's fractions are just its hundredths now). Their bounds are stored, worked out again when what they come of changes. HP got a min, lower and upper like the needs' (`minHp`, `lowerHp`, `upperHp`; the last two do nothing yet). Each stat can have max modifiers (`AbsoluteMaxModifier`: a wound, a blessing), making its effective max; nothing adds them yet. `Needs.isNeeds` became `Vitals.isVitals`, `NEED_UNIT` `VITAL_UNIT`, and the rule-based `maxHpOf` `baseMaxHpOf` (`maxHpOf` is the effective max now). Save format 14.
- The Inventory dialog became a stack of grids, one per section (`myt.Grid`), each under its title: columns for type, item, weight and volume, then the actions: Take or Equip / Unequip (icons), Eat, Drink and Fill together, Drop and Transfer (icons). A section's totals moved into its headings, and rows are shaded alternately. A container's row shows its count, and what's in it against its limits; what's equipped, in green, what it counts for. In a Transfer, what's moving and Cancel sit beside the Load bar. What's equipped has no Drop or Transfer. Type, Item, Weight and Volume sort every section (what's equipped first, what's in a thing under it); the faint lines between categories went. Take all left the dialog.

## 2026-11-29
- **Encumbrance**: the weight a piece of yours carries, of the most it can. Low, more action points back (up to 1.25×); high, everything costs more (up to 1.25×). What's equipped counts for 3/4 of its weight and 1/2 its volume. Over the limits (unequipping, or str or con down), **overloaded**: it can't move, and in its swarm's step it stays put, its link breaking only if it must. A Load bar in the info panel and the Inventory dialog, and a line in the sheet.
- Food and drink count for more the emptier hunger and thirst are: each bit of a gain worth `consumeEmptyFactor` (2) times itself at the need's min, falling to nothing at its max (`Needs.consumedGain`). What they take is as it is.
- **Several backgrounds** a creature, from a background block (`[[count, what], ...]`: an id given, a list or `"*"` to pick from). Characters' is `character`'s in `entities.json5` (a map can have its own), `[[1, "adventurer"], [1, "*"]]`: every character is an **adventurer**, which has the canteen, food and belt pouch, and the backgrounds and enemies no longer carry canteens. Enemies' profiles have blocks too, picked at random. `piece.background` became `piece.backgrounds`. Save format 13.
- When enemies coming into view stop Go to, Explore or Rest, the view pans and zooms (animated) to frame the piece and them inside the follow margin.
- `App.js` split: Go to, Explore, Rest, Snake and Tree moved into `control/AutoPilot.js`, and the Inventory dialog's actions into `control/InventoryControl.js`.
- The history notes in DESIGN.md and in code comments moved here.
- `Game.js` split: what's open, floors, solids and barriers into `Terrain.js`, fog of war into `Sight.js`, link trees (ranks, placing, heal flow, detach and attach) into `Links.js`, the game as data and the save lockout into `Saving.js`, and animation into `Animation.js`, all modules Game includes.
- The tests stopped breaking on retuning:
  - they play with copies of the rules and data entries they were written against (`tests/test-rules.json5`, `tests/test-data.json5`);
  - they read the rest from the code and data: the save version, the test character, and the UI's text from i18n;
  - `Math.random` is seeded per test.
- The tests got quicker (about 9 minutes to 5 on one worker): `startGame` skips the brief and creating a character (App's `quickStart`), turns animation off with the beats as short as can be, and serves the data from memory.

## 2026-11-28
- **Rest** (Shift+R): settling, then resting, the turns going by by themselves. Keys became case-sensitive (r rallies, R rests), and every other key its lower-case letter.
- **Decay** (`Decayable.js`): corpses rot to bones, bones and mold cake crumble to dust. Later the same day: where things decay (`insideOf`, `notInsideOf`), the countdown pausing elsewhere. Save formats 10 and 11.
- **Needs' stats per stat** (`exprTable`): low fatigue takes from str, agl, dex, con and wil (not just every stat alike), and max HP follows con. The character sheet shows stats the needs change in red or green. Needs keep their place when stats change (`rescaleNeeds`).
- Food by species (`quench`, `satiates`, `heals`, `rests` may be `{species:n}`): goblins carry mold cake; the urchin no longer starts with jerky.
- **Save lockout** (`saveLockout`, 500 turns) against save scumming. Save format 12.
- **Footing**: floors' `noJump`, `offenseAdj` and `defenseAdj` (mud, ice, streams and pools).
- **Flanking**: `flankAdjacent`, `flankSplit`, `flankOpposite`.
- Explore goes out of its way for loot, gold on the ground and, while its swarm is hurt, heal tiles (`exploreDetour`).
- The squad AI rework, in stages:
  - Squads plan with footing and flanking. Exposure became the damage expected next turn, where it had been a flat penalty for each piece left next to a player piece (`caution` × the pieces in its subtree).
  - Enemies break barriers (solids, barricades, barred doors). Until then only your pieces broke solids.
  - Tuning and speed: planning had got 2–4 times slower with footing and flanking, and caching brought it back. The simulator gained `--swarm`, `--terrain mixed`, `--ai` and `aiMs`.
- **The movement mode toggle went** (**Move: …** in the footer, M, saved with the game). Your steps are Fixed, falling back to Follow, then Free. Before, you picked Fixed or Follow, and Follow kept you from jumping. Go to and Explore had always gone in Follow, so the toggle mattered only for steps by hand.
- A step into a fixture never attacks it: it used to, which broke chests you meant to open. Stepping into a container opens it instead (`containerStep`).
- Inventory:
  - I opens the Inventory dialog and H the character sheet; it had been the other way round. H and I switch between the two.
  - The scroll stays put after an action, where it went back to the top.
  - Inventories are ordered: what's equipped first, then by category.
  - All of the ground next to a piece is in reach. At first only what held things there was (a corpse, and what was in it).
  - What a piece wore when it died stays equipped on its corpse; it was unequipped before.
- Pieces can be named (any piece, its name editable in the character sheet).
- The info panel shows the selected piece; it had shown the core's HP. The part of an AP point past its whole ones shows grey.
- Go to and Explore no longer replace the status line while going.
- The piece menu shows each item's key. No button takes Space, so Space always ends the turn. Buttons focused by keyboard look hovered.
- A white arrow points at the origin when it's off the board, and every edge arrow shows how far off what it points at is.
- Caverns spawning: a cell where regions overlap is always the same region's (`regionIdAt`). It had gone by the order the sites near it were asked about, so going back into a tunnel could count as a new one and spawn a band.
- The help text was rewritten.

## 2026-11-27
- **Items and inventories** (`Items.js`, `items.json5`, from Ouroboros): reach, take, drop, transfer, take all (take and drop cost an action at first), and corpses holding what a piece had. Save format 8.
- **Gold became an item** (`gold_coin`). It had been one number, `Game.gold`.
- **Container fixtures** (chest, cabinet, table), **equipment** and **starting items**.
- **Needs**: thirst, hunger and fatigue (`Needs.js`). Save format 9.
- Rally lasts 5 turns; it was 3.
- The character sheet got two columns.

## 2026-11-26
- **Species** (save version 5) and **backgrounds** (save version 6), with `statAdj`. Backgrounds replaced `characters`, the adventurer class.
- **Character creation** (save version 7).
- XP kept in hundredths. **Stat points** (save version 4), with level-ups shown.
- **Whose kill** (`lastHitBy`), **multi-kills** (replacing the score combo) and **XP sharing** along links, the first thing rank sets.
- The data files: `init.json5` includes the rest.
- The character sheet moved to `view/CharacterSheet.js`; the piece menu took its current order.
- The board fills the window, with the header and footer over it.

## 2026-11-25
- **Gold replaced score.** Score had come from three things, and the header showed it as *to spend / earned in all*:
  - kills, as a combo: n kills in one move scored n × their total score value (n² for 1-point enemies), counting pieces destroyed below a killed one;
  - healing nobody needed (`healScore`, 1 a point);
  - loot.
- **Rally** replaced Heal, which spent score: `healCost` (5 × core level) for `healAmount` (4 × core level) HP, flowing along links. `rallyRefresh` arrived at the same time.
- The `advance` setting went: advancing after a kill is always on, and Attack is how to strike without moving.
- **Jump** costs an action and exhausts the piece. It had cost `jumpCost`, 2 points, so goblins (pool 1.8) couldn't jump, and the AI kept a distance field without jumps for them.
- **Status effects** (`Effects.js`): muted, hidden, icons.
- AP left the footer; it shows only in the info panel.
- **Use** (U) and **Attack** (F).
- **Features**: barricades, doors, facing and actions, describing state, and doors in pathing.
- Expressions gained all of Math but `random`, where they had had only `min max floor ceil round sqrt log abs`. They also gained comparisons, `&& || !` and `c ? a : b`.
- **Streams** and pools in the caverns.
- The squad AI scores expected damage: until then every hit was a sure 1 damage. Stale plans are replanned.

## 2026-11-24
- **Stats and combat** (`Combat.js`): level replaced rank wherever rank stood for strength. That covered HP, costs, spawn pressure (the proximity generator's had been tied to rank), the caverns' challenge, goals, and the symbol in a piece, which had shown rank.
- **Action points** replaced moves per turn, Recover, Quicken and a jump's tiredness (a jump had left the piece unable to act that turn or the next).
- Tuning lives in `data/rules.json5`.
- **Floor tiles** and their `moveCost`.
- Tiles and fixtures split. Heals, harms and loot had been tiles too, so a cell couldn't have terrain and one of them.
- Breaking a solid does the damage roll less its DR (it had been the attacker's rank less the DR). Broken solids leave their kind's floor.
- `extends` for data entries.
- **Caverns spawning**, with challenge tiers eased for a single piece.
- **The combat simulator** (`npm run sim`).
- In the UI:
  - shadows, odds on hover, the combat log and the Animation speed preference;
  - arrows for enemy squads off the board;
  - moves out of sight take no time;
  - every Go to or Explore turn takes at least a beat;
  - a link into the fog runs as wide as at its parent's end. The lone piece's tapering stub had been too faint to see.

## 2026-11-23
- A Follow step became a search. Taking the best cell for each piece in turn had failed where an early piece's choice blocked a later one. A step that can't be done in Follow is tried in Fixed, then Free.
- Free stopped being a mode you pick; shift-click took it over.
- Go to and Explore **untangle** a stuck swarm (`planUntangle`). Before, a stuck step tried other steps no further from the goal, then a swap, then a jump.
- Jump by clicking; swap by Alt-click.
- **Named enemies** and enemy groups.
- **Formations**: Snake and Tree.
- The canvas sizes itself from a `ResizeObserver`. It had sized from window resizes, one resize behind.
- Links run from piece edge to piece edge, not centre to centre.

## 2026-11-22
- Keys: Space ends the turn, S recenters and Enter opens the piece menu. Before, Enter ended the turn, Space recentered, ← / → moved, S swapped and X detached. W and X zigzag.
- Followers go in footsteps. They had kept their places relative to each other, which caught stretched links on wall corners.
- **Go to and Explore**. Cell keys became numbers: Explore had been making some 6 MB of garbage a step. `Game.reset` stopped setting a global `hc.GRID` for the quadrant radius.
- The enemy AI became a map component. Components declare **attrs**, including tables. A map file names its `tileGenerator`, `spawnGenerator` and `enemyAI`; before, it had flat `attrs` for all of them.
- Map rules live in `game.rules`, and are saved. Until then they were written into `hc.cfg` while a map was played.
- The Follow margin preference arrived; the margin had been a fixed 100 px.
- **The caverns tile generator**:
  - crowding, junctions, collapses, cavern loops and limited size;
  - tunnels walked a quarter of a cell at a time. Before, a tunnel swung side to side off the straight line, its points spaced along it, so thin, tangled tunnels had gaps;
  - dead ends from `deadEndTable`. There had been only the lasso, a plain ring, at `tunnelLassoChance`%;
  - joined caverns that join only when they can touch. They had always joined, a gap left over becoming a channel much wider than any tunnel.
- The golden path keeps only its last `corePathLength` steps; it had kept every step since the start.

## 2026-11-21
- **Map components** (`MapComponent`, tile and spawn generators). Levels were renamed maps.
- **Preferences** are the player's alone. Until then the rules were all settings the player could change, per map, where the map allowed (a map could mark one `pref` to show it).
- **Fixture kinds** (heal, harm and loot subtypes) replaced several things:
  - heal tiles worth ⌊unvisited neighbouring quadrants ÷ 2⌋ + 1;
  - the countdown every tile started with (shown in a dashed outline; a tile arming under a piece took effect);
  - the harm damage and loot score settings;
  - the heal combo.
- Quadrants stopped drawing lines of their own.
- Place puts the new piece next to the selected piece and links it there. Before, it went on any cell next to any piece, and then you chose the piece to link to.
- The selection stays on a piece after it acts; it used to jump to the next piece that could still move.
- **The piece menu**: the actions had been in the footer, which was getting cluttered.
- **Jump** (enemies too) and **Swap**.
- Moves are animated. Links into the fog show as stubs.
- **See-through solids** (opacity) and **hole subtypes**.

## 2026-11-20
- **Movement modes**: Fixed, Free and Follow.
- **Detach and attach**.
- **Solids are made of materials**.
- An isometric view was prototyped, and set aside.

## 2026-11-19
- **Border walls**, with quadrants of radius 5 for bigger rooms. The radius had been 3, and 2 before that.

## 2026-11-18
- **Hex only.** A square grid (8 neighbours, Chebyshev distance, 5×5 quadrants) was dropped after playtesting both.
