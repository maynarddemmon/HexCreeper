# HexCreeper

A turn-based dungeon crawler on a hex grid. You make a character in a town beside the mountains, buy what you can afford, and go down into the caves under them, alone or with followers you've hired. *(Working title, until it has a theme.)*

**▶ Play it here: [maynarddemmon.github.io/HexCreeper](https://maynarddemmon.github.io/HexCreeper/)**

It runs in a desktop browser with WebGL 2. Save keeps one game in the browser; Export writes it to a file, and Import reads one back. It's a work in progress: the caves can be explored to the bottom, but there's no ending yet, and a new version may not load an older one's saves.

## How it plays

- **One character to start with**, of a species and a background: stats, skills that improve as you use them, wounds, gear that wears out, and thirst, hunger and fatigue to keep up with. If it dies, the game is over.
- **Everything costs action points.** A step, an attack or a jump is one; smaller things, a part of one. Then the enemies move.
- **Combat** is a roll of your weapon's skill against the target's defense, with damage by type, armor, critical hits and fumbles, flanking, high ground, reach, throwing and shooting.
- **Enemies have to notice you**: they stay put or roam till one sees you, and Stealth lets you get closer first.
- **Enemies come in squads** (goblins, kobolds, orcs, ogres and worse) that plan together: they flank, keep out of what would hurt them, hang back to shoot, and break up when their leader falls.
- **The town** has shops, a fire to cook on, and a tavern with a bar and a barkeep who knows everybody for hire in town. From level 4 you can hire them for gold or talk them into coming. They follow you and fight by themselves, or do as you say.
- **Leaders make those they lead better**, by their background, while they're near enough. So who leads whom matters, on both sides.
- **The caves** are 24 maps, most of them joined so you can see and walk straight from one into the next: the Caverns, the Basalt Caverns, the Obsidian Passages and the Eolian Caves, three maps each, with the Ice, Fire, Crystal and Wind Caverns branching off them. Each has an altar to find and sanctify, which opens a quick way back to town.
- **The world is made of stuff.** Walls break, liquids flow and mix, fire spreads, smoke hides and chokes, and wind blows you off ledges. You see only what your party can see, and the caves are dark without a lantern.
- **There are other maps too**: Endless Play, Open Ground, the Warrens and the Hedge Maze.

**Help**, in the game's header, has the full rules and controls.

## Running locally

There's no build step. The game loads its code with a small script loader, so serve it over HTTP rather than opening the file. From the project root:

```
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

## Linting and tests

The linter and tests need Node.js. Install the dev dependencies once, plus the browser the tests drive:

```
npm install
npx playwright install chromium
```

Then:

```
npm run lint    # ESLint over the game code and the tests
npm test        # Playwright tests in a headless browser
```

The tests start their own static server and load the real `index.html`, then drive the game through `hc.app.game`. Most clear the board first, so they test exactly the pieces and tiles they place. They check that:

- the game starts with no errors or warnings;
- the hex geometry is sound: areas of cells tile the plane with no gaps or overlaps, rings and picking are exact;
- the rules behave as intended: action points, combat, skills, items and what wears them, needs, wounds, followers, boons, liquids, gases, fire, altars;
- every cave map is laid out so that all its places can be reached, whatever the seed;
- enemy squads path around what would hurt them, strike and pull back, shoot, flee, and don't wait forever;
- fog of war: the vision radius, walls and smoke blocking sight, and what's out of sight staying as last seen;
- saving: a saved game comes back intact on reload, a save of another version is cleared and the maps are shown, and the last save can be loaded after losing;
- the UI works: header buttons, help, the piece menu, keyboard moves, the character sheet and the Inventory, and settings.

So that retuning the game doesn't break them, the tests (see `tests/helpers.mjs`):

- play with the rules in `tests/test-rules.json5` in place of `data/rules.json5`'s, and with the data entries in `tests/test-data.json5` (the human, the urchin, goblins, creepers, some floors, solids and fixtures) in place of the data's: both are copies of what the tests were written against. A test that depends on another rule or entry's numbers adds it there; one that tests the data itself starts with `startGame(page, {realData:true})`;
- read the rest from the code and data: `readData` (a data file, as the tests have it), `TEST_CHARACTER` (made from the data), `SAVE_VERSION`, and `T(key, ...args)` for the UI's text, from `i18n/en-US.js`;
- seed `Math.random` from each test's title, so a test plays the same every run.

And so that they're quick, `startGame`:

- goes straight into the game (`hc.quickStart` in localStorage: see App's `quickStart`), without the map's brief or creating the character; `startGame(page, {quickStart:false})` for a test of those;
- turns animation off, and makes Go to, Explore and Rest's beat a turn as short as it can be (`noAnimation`); `startGame(page, {animate:true})` for a test of animation;
- serves the data from memory, made once a worker.

### Combat simulator

`npm run sim` plays fights between a hero and enemy groups with the real game code (rules, profiles, action points, squad AI) in headless Chromium, and prints win rate, turns, HP left, damage, hit rates, attacks from range (shots, theirs) and the turn of the enemies' first attack for each challenge tier of a map, or each group you name:

```
npm run sim -- --level 2 --tiers 0,3,5,7 --fights 300
npm run sim -- --groups goblin,goblin_pair --rule "hitChance=50 + 4 * (accuracy - defense)"
npm run sim -- --level 3 --background hunter --stat dex=13 --groups goblin_skirmishers,orc_band
```

Options: `--map` (caverns), `--level` (1), `--species` (human), `--background` (the hero's gear: hunter a bow, soldier a spear, thief darts, farmhand a sling; urchin if not given), `--stat name=value` (repeatable, over its baseline), `--train` and `--favor` (the skill its character trains and favors: its weapon's if not given; its skills are built from its level, as an enemy's are), `--items` (what it carries in place of its background's gear, e.g. `long_sword,leather_armor,iron_helm,dart:8`: gear for its level), `--tiers` or `--groups`, `--raise n` (how many levels higher than their kind's the enemies are: the map's `enemyLevels` if not given), `--followers soldier,hunter` (followers of those backgrounds, at the hero's level, on auto-pilot), `--terrain open|mixed`, `--hold` (the hero never steps: how readily the enemies come on), `--ai name=value`, `--fights` (200), `--distance` (4), `--max-turns` (100), `--seed` (1), `--rule name=formula` (repeatable), `--json`. In the browser, open `index.html?dev` and call `hc.simulate({...}, rows => console.table(rows))`. A simple bot plays the hero (it attacks the weakest enemy next to it, else makes its best reach, shot or throw, else steps toward the nearest; it doesn't throw its weapon, pick anything up or keep its distance), so the numbers are on the hard side; see `js/hc/dev/Simulate.js`.

**God mode**, for looking into a game from the browser's console: open `index.html?dev` and use `gm` (`js/hc/dev/GodMode.js`; `gm.help()` lists them). `gm.revealMap("caverns_2")` makes a map's whole cave network and shows it (the current map if no id); `gm.to("caverns_2", x, y)` takes your selected piece, and what's linked below it, to that cell of the map (its start, if `x` and `y` aren't given), for nothing, unless it's solid or it couldn't stand there; `gm.follower("soldier")` gives your selected piece a follower of that background (your own, if not given), at its level; `gm.dumpObj("map", "caverns_2")` logs an object to inspect and returns it (`map`, `def`, `generator`, `spawner`, `rules`, `piece`, `bridge`, `game`); `gm.checkReach("caverns_2")` lists a map's bridges, teleporters and places, and whether each can be reached on foot from your pieces there (or its start), as a table.

`npm run setup-hooks` turns on a pre-commit hook that runs the linter and the startup tests. `npx playwright test --headed` shows the browser while they run, and `npx playwright test combat` runs a single file.

## Project layout

| Path | Contents |
|---|---|
| `index.html` | Entry point: colors (light and dark), button styles, locale detection and script loading |
| `js/hc/hc.js` | The `hc` namespace, the tunable numbers, the UI theme and config, and small utilities |
| `js/hc/component/` | Reusable [myt](https://github.com/maynarddemmon/myt) views, taken from TimeCorps: `Misc.js` (layout views, `Panel`, `LabeledValue`), `Btn.js` (`Btn`, `UnderlineBtn`, `SquareBtn`, `ToggleBtn`), `Grid.js` (grids: their cells and headings), `Dialogs.js` (modal, confirm and acknowledge dialogs, and `hc.dialogUtil`) |
| `js/hc/model/` | The game itself. `Game.js` (state, pieces and the turn) includes a module for each of its parts, each with a comment at its top saying what it does. Among them: |
| | *Moving and seeing:* `Grid.js` (hex geometry), `Terrain.js`, `Movement.js`, `Vaulting.js` (with a pole), `Sight.js`, `Navigation.js` (routes for Go to and Explore), `Bridges.js` and `Teleporters.js` (ways between maps), `Swimming.js`, `Prone.js`, `Knockback.js`, `Daytime.js` (the time of day, and its light) |
| | *Characters:* `Characters.js`, `Traits.js`, `Skills.js`, `SkillUses.js`, `Needs.js` (thirst, hunger, fatigue), `Vitals.js` (HP and wounds), `Effects.js` |
| | *Your party:* `Links.js` (who leads whom, rank), `Boons.js`, `Follow.js`, `AutoFight.js` (followers' orders), `Recruits.js` (adventurers for hire), `People.js`, `Wander.js` (people who walk about) |
| | *Fighting:* `Combat.js`, `Attacks.js` (reach, throws and shots), `Damage.js`, `Harms.js` |
| | *Things:* `ItemKinds.js` (what each kind of item has), `Items.js`, `Equipment.js`, `Reach.js` (what's in reach, taking and giving), `Collect.js` (auto-collect), `AutoEat.js`, `Trade.js`, `Durability.js`, `Repair.js`, `Decayable.js`, `Cooking.js`, `Recipes.js` |
| | *The world:* `Liquids.js`, `Flow.js`, `Gases.js`, `Fires.js`, `Heat.js`, `Winds.js`, `Gusts.js`, `Prayer.js` (gods and altars), `Quests.js` (the graph of what you're doing), `Talks.js` (conversations) |
| | *Settings and saves:* `Settings.js` (preferences and map rules), `Attrs.js`, `Saving.js` (the game as data, the save lockout), `Persistence.js` (the save, in the browser's database or a file) |
| `js/hc/model/tile/` | What stands on a cell: `Solids.js`, `FixtureKinds.js` (what each kind of fixture has), `Fixtures.js`, and `Subtypes.js` (the data's `extends`) |
| `js/hc/model/map/` | `Maps.js` (loads the data, `data/init.json5` and what it includes, and map files), `DataCheck.js` (warns of what the data names that isn't there), and what makes a map: `tile/` (its cells: caverns, passages, laid out by hand, endless), `spawn/` (its enemies), `enemy_ai/` (`SquadAI.js` plays the enemies' turn) |
| `js/hc/view/` | `View.js` (canvas, camera, shared view state), `Render.js` and the other `Render*.js` (draw the board; its terrain and fixtures with WebGL, `RenderGL.js`), `GameView.js` (the myt view holding the canvas, and mouse input), `InfoPanel.js`, `PieceMenu.js`, `BoardModes.js` (what a click does while attacking, throwing, jumping...), `CharacterSheet.js` (Character, Skills, Traits, Inventory, Quests and Personae, a tab each; its lines and its grids' rows, `SheetParts.js`; its last two pages, `SheetPages.js`; what it says of a piece, `SheetRows.js`), `Ragdoll.js` and the other `Ragdoll*.js` (its Inventory: the piece as a figure, to drag things onto), `TalkDialog.js` (talking to people: `HireDialog.js`, `KeeperDialog.js`), `MapsDialog.js`, `MapBrief.js`, `SettingsDialog.js` |
| `js/hc/control/` | The App's workings, split out of it: `AutoPilot.js` (Go to, Explore and Rest, a turn at a time), `Menus.js` (what the piece menu offers, with its keys, and the menus a choice opens), `CharacterControl.js` (what the character sheet shows of the game, and creating a character), `InventoryControl.js` (the Inventory's actions, and what's in reach), `RagdollControl.js` (its doll and hexes, and what's done with them: `RagdollSnapshot.js`, what there is to show, `RagdollWords.js`, what it's called, `RagdollPlans.js`, where things can be dragged, and `RagdollActs.js`, putting, treating, praying and setting up a ladder) |
| `js/hc/App.js` | The root view: the header bar and its buttons, keyboard input, the combat log, new games, saves and the dialogs |
| `js/hc/manifest.js` | Which file provides and requires what, for the loader |
| `i18n/` | UI text (`en-US.js`) and myt's own resources |
| `data/help.txt` | The How to Play text, loaded when help opens |
| `data/init.json5` | The list of maps, the default map, and the data files it includes: `rules.json5` (the rules' defaults), `environs.json5` (materials, solids, holes, floors, fixtures, the light), `items.json5` (item kinds, corpses among them), `skills.json5`, `entities.json5` (species, backgrounds, enemies and their groups), `gods.json5`, `recipes.json5` |
| `data/gamemap/`, `data/layouts/` | One JSON5 file per map, and per place laid out by hand inside one (temples, a treasure room) |
| `data/quests/`, `data/people/` | The quests' graph, in as many JSON5 files as `init.json5` lists; and a file for each person with something to say: who they are and their conversation |
| `lib/` | The script loader, myt and JSON5 |
| `fonts/`, `img/` | [Metamorphous](https://fonts.google.com/specimen/Metamorphous) (OFL), the GitHub mark, and in `img/icons/` the [Lucide](https://lucide.dev) icons the UI and items use (ISC; only the ones used are copied in, from the `lucide-static` package, and `trousers.svg` from `@lucide/lab`), with the item icons drawn for HexCreeper in their style (marked so in each file: `arrow`, `belt`, `bolt`, `boot`, `breastplate`, `club`, `crossbow`, `dagger`, `dart`, `granules`, `helm`, `muffin`, `padded-coat`, `quiver`, `sack`, `sling`, `spear`, `staff`, `scabbard`, `holster`, `strap`, `pole`, `telescope-pole`, `ladder`, `ring`, `brooch`, `necklace`, `crampons`, `torch`, `torch-lit`, `flint-and-steel`) |
| `docs/DESIGN.md`, `docs/design/` | The design notes: every rule, its numbers and the reasoning behind them, as the game is now. DESIGN.md is the index; each topic is a file in `docs/design/` |
| `docs/CHANGELOG.md` | What changed when, and what it replaced |
| `docs/PLAYTESTS.md` | The playtest log |
| `tests/` | Playwright tests (`npm test`) and their static server |
| `tools/sim.mjs`, `js/hc/dev/` | The combat simulator (`npm run sim`) and god mode (`gm`), loaded in the game only with `?dev` |
| `tools/town.py` | Makes the town's map file, `data/gamemap/town.json5`, from the shapes of its parts (`python3 tools/town.py data/gamemap/town.json5`) |

### Code conventions

Each file is wrapped as `(pkg => { 'use strict'; … })(hc);` and adds what it provides to the `hc` namespace. `manifest.js` lists those names, so the loader can load files in dependency order. The board is drawn on one canvas, with WebGL under it, for speed; everything around it (header, info panel, dialogs) is myt. All UI text comes from `i18n/en-US.js` via `myt.I18N`. The view files share mutable state (the camera, the hover cell and the current input mode) through `hc.view`.

The game rules only use `hex.dirs` (the neighbor offsets) and `hexDist()` (grid distance), so the hex geometry lives in `model/Grid.js`.

## License

MIT. See [LICENSE](LICENSE).
