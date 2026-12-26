# HexCreeper

A turn-based swarm game on an infinite grid. You start as a single core piece and grow a swarm of linked pieces, holding off ranked enemy squads while you explore for healing and score. *(Working title, until it has a theme.)*

**▶ Play it here: [maynarddemmon.github.io/HexCreeper](https://maynarddemmon.github.io/HexCreeper/)**

It runs in a desktop browser. It's a work in progress, and games aren't saved between sessions.

## How it plays

- **The swarm is a tree.** Every piece you place links to a neighbor, its parent. A link says who leads whom: each piece moves and strikes for itself, and those you lead come along after their leader while no enemy's in sight. If a leader is destroyed, those it led are let go.
- **Rank** is 1, or 1 + the lower of a piece's two highest-ranked children, so a full binary tree ranks up fastest but is the most fragile. Max HP is 2 × rank. Your highest rank is how many pieces you may move each turn, and your core's rank sets the cost to place a piece or buy a heal (5 × rank).
- **Moving onto an enemy attacks it.** Killing *n* enemies in one move scores *n²*, and a kill lets the attacker advance into the empty cell.
- **Enemies come in squads**: link trees with ranks of their own. A squad gets as many actions as its rank and plans its turn piece by piece. Waves grow with your rank, not with time.
- **Quadrants** generate a heal tile and a harm tile each, once, as you approach them. Heal tiles are worth more near unexplored ground; harm tiles hurt the first piece that steps on them, then are gone. Both count down before they appear. Borders between quadrants are often walls (of solid tiles, or sometimes holes) with a narrow door, making chambers. Each quadrant also gets a clump of up to five solid tiles and a clump of up to three holes. Nothing can enter either; solid tiles block sight, holes don't.
- **Fog of war.** You only see enemies within 12 steps of your pieces, and solid tiles block the view. Tiles stay on the map once seen. It can be turned off, or the radius changed, in Settings.

The in-game **Show help** panel has the full rules and controls, and **Settings** has every tunable number.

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
- the hex geometry is sound: quadrants tile the plane with no gaps or overlaps, rings and picking are exact;
- the rules behave as intended: ranks, moves per turn, link range, group attacks and combos, advancing after a kill, tiles and their countdowns, heal flow and the paid heal;
- enemy waves follow your rank, squads path around harm, solid and hole tiles, strike and pull back, and don't wait forever;
- fog of war: the vision radius, solid tiles blocking sight (and the edge rule), and seen tiles staying shown;
- saving: a saved game comes back intact on reload, a bad save is cleared and the maps are shown, and the last save can be loaded after losing;
- the UI works: header buttons, help, click versus shift-click, keyboard moves and settings.

So that retuning the game doesn't break them, the tests (see `tests/helpers.mjs`):

- play with the rules in `tests/test-rules.json5` in place of `data/rules.json5`'s, and with the data entries in `tests/test-data.json5` (the human, the urchin, goblins, creepers, some floors, solids and fixtures) in place of the data's: both are copies of what the tests were written against. A test that depends on another rule or entry's numbers adds it there; one that tests the data itself starts with `startGame(page, {realData:true})`;
- read the rest from the code and data: `readData` (a data file, as the tests have it), `TEST_CHARACTER` (made from the data), `SAVE_VERSION`, and `T(key, ...args)` for the UI's text, from `i18n/en-US.js`;
- seed `Math.random` from each test's title, so a test plays the same every run.

And so that they're quick, `startGame`:

- goes straight into the game (`hc.quickStart` in localStorage: see App's `quickStart`), without the map's brief or creating the character; `startGame(page, {quickStart:false})` for a test of those;
- turns animation off, and makes Go to, Explore, Rest and formations' beat a turn as short as it can be (`noAnimation`); `startGame(page, {animate:true})` for a test of animation;
- serves the data from memory, made once a worker.

### Combat simulator

`npm run sim` plays fights between a hero and enemy groups with the real game code (rules, profiles, action points, squad AI) in headless Chromium, and prints win rate, turns, HP left, damage, hit rates, attacks from range (shots, theirs) and the turn of the enemies' first attack for each challenge tier of a map, or each group you name:

```
npm run sim -- --level 2 --tiers 0,3,5,7 --fights 300
npm run sim -- --groups goblin,goblin_pair --rule "hitChance=50 + 4 * (accuracy - defense)"
npm run sim -- --level 3 --background hunter --stat dex=13 --groups goblin_skirmishers,orc_band
```

Options: `--map` (caverns), `--level` (1), `--species` (human), `--background` (the hero's gear: hunter a bow, soldier a spear, thief darts, farmhand a sling; urchin if not given), `--stat name=value` (repeatable, over its baseline), `--train` and `--favor` (the skill its character trains and favors: its weapon's if not given; its skills are built from its level, as an enemy's are), `--items` (what it carries in place of its background's gear, e.g. `long_sword,leather_armor,iron_helm,dart:8`: gear for its level), `--tiers` or `--groups`, `--raise n` (how many levels higher than their kind's the enemies are: the map's `enemyLevels` if not given), `--swarm n`, `--followers soldier,hunter` (followers of those backgrounds, at the hero's level, on auto-pilot), `--terrain open|mixed`, `--hold` (the hero never steps: how readily the enemies come on), `--ai name=value`, `--fights` (200), `--distance` (4), `--max-turns` (100), `--seed` (1), `--rule name=formula` (repeatable), `--json`. In the browser, open `index.html?dev` and call `hc.simulate({...}, rows => console.table(rows))`. A simple bot plays the hero (it attacks the weakest enemy next to it, else makes its best reach, shot or throw, else steps toward the nearest; it doesn't throw its weapon, pick anything up or keep its distance), so the numbers are on the hard side; see `js/hc/dev/Simulate.js`.

**God mode**, for looking into a game from the browser's console: open `index.html?dev` and use `gm` (`js/hc/dev/GodMode.js`; `gm.help()` lists them). `gm.revealMap("caverns_2")` makes a map's whole cave network and shows it (the current map if no id); `gm.to("caverns_2", x, y)` takes your selected piece, and what's linked below it, to that cell of the map (its start, if `x` and `y` aren't given), for nothing, unless it's solid or it couldn't stand there; `gm.follower("soldier")` gives your selected piece a follower of that background (your own, if not given), at its level; `gm.dumpObj("map", "caverns_2")` logs an object to inspect and returns it (`map`, `def`, `generator`, `spawner`, `rules`, `piece`, `bridge`, `game`); `gm.checkReach("caverns_2")` lists a map's bridges, teleporters and places, and whether each can be reached on foot from your pieces there (or its start), as a table.

`npm run setup-hooks` turns on a pre-commit hook that runs the linter and the startup tests. `npx playwright test --headed` shows the browser while they run, and `npx playwright test combat` runs a single file.

## Project layout

| Path | Contents |
|---|---|
| `index.html` | Entry point: colors (light and dark), button styles, locale detection and script loading |
| `js/hc/hc.js` | The `hc` namespace, the tunable numbers, the UI theme and config, and small utilities |
| `js/hc/component/` | Reusable [myt](https://github.com/maynarddemmon/myt) views, taken from TimeCorps: `Misc.js` (layout views, `Panel`, `LabeledValue`), `Btn.js` (`Btn`, `UnderlineBtn`, `SquareBtn`, `ToggleBtn`), `Dialogs.js` (modal, confirm and acknowledge dialogs, and `hc.dialogUtil`) |
| `js/hc/model/` | `Grid.js` (hex geometry), `PieceTypes.js`, `Game.js` (state, pieces, moves and the turn), and the modules it includes: `Terrain.js` (what's open, floors, solids, barriers, the enemies' distance field), `Sight.js` (fog of war), `Links.js` (ranks, placing, heal flow, detach and attach), `Saving.js` (the game as data, the save lockout), `Animation.js` (what the view animates), `Items.js` (items and inventories), `Trade.js` (buying and selling at a shop), `Needs.js` (thirst, hunger, fatigue), `Decayable.js` (what rots, and when), `Navigation.js` (routes for Go to and Explore), `Settings.js` (preferences and map rules), `Attrs.js` (declaring and checking them), `Persistence.js` (the save game, in localStorage), `MapComponent.js`, `Generators.js`, `ProximityTileGenerator.js`, `CavernsTileGenerator.js`, `LayoutTileGenerator.js`, `ProximitySpawnGenerator.js`, `EnemyAI.js`, `SquadAI.js` (what makes a map's tiles and enemies and plays the enemies' turn), `Maps.js` (loads the data, `data/init.json5` and what it includes, and map files) |
| `js/hc/view/` | `View.js` (canvas, camera, shared view state), `Render.js` (draws the board), `GameView.js` (the myt view holding the canvas, the info panel and mouse input), `SettingsDialog.js`, `MapsDialog.js`, `CharacterSheet.js` (the character sheet: Character, Skills and Inventory, a tab each), `Ragdoll.js` (its Inventory: the piece as a figure, to drag things onto) |
| `js/hc/control/` | The App's workings, split out of it: `AutoPilot.js` (Go to, Explore and Rest, a turn at a time), `InventoryControl.js` (the Inventory's actions, and what's in reach), `RagdollControl.js` (its doll and hexes, and where things can be dragged) |
| `js/hc/App.js` | The root view: the header bar and its buttons, keyboard input, the piece menu, new games and the help dialog |
| `js/hc/manifest.js` | Which file provides and requires what, for the loader |
| `i18n/` | UI text (`en-US.js`) and myt's own resources |
| `data/help.txt` | The How to Play text, loaded when help opens |
| `data/init.json5` | The list of maps, the default map, and the data files it includes: `rules.json5` (the rules' defaults), `environs.json5` (materials, solids, holes, floors, fixtures, the light, status effects), `items.json5` (item kinds, corpses among them), `entities.json5` (species, backgrounds, enemies) |
| `data/gamemap/` | One JSON5 file per map |
| `lib/` | The script loader, myt and JSON5 |
| `fonts/`, `img/` | Space Mono (OFL), the GitHub mark, and in `img/icons/` the [Lucide](https://lucide.dev) icons the UI and items use (ISC; only the ones used are copied in, from the `lucide-static` package, and `trousers.svg` from `@lucide/lab`), with the item icons drawn for HexCreeper in their style (marked so in each file: `arrow`, `belt`, `bolt`, `boot`, `breastplate`, `club`, `crossbow`, `dagger`, `dart`, `granules`, `helm`, `muffin`, `padded-coat`, `quiver`, `sack`, `sling`, `spear`, `staff`, `scabbard`, `holster`, `ring`, `brooch`, `necklace`, `crampons`, `torch`, `torch-lit`, `flint-and-steel`) |
| `docs/DESIGN.md`, `docs/design/` | The design notes: every rule, its numbers and the reasoning behind them, as the game is now. DESIGN.md is the index; each topic is a file in `docs/design/` |
| `docs/CHANGELOG.md` | What changed when, and what it replaced |
| `docs/PLAYTESTS.md` | The playtest log |
| `tests/` | Playwright tests (`npm test`) and their static server |
| `tools/sim.mjs`, `js/hc/dev/` | The combat simulator (`npm run sim`) and god mode (`gm`), loaded in the game only with `?dev` |
| `tools/town.py` | Makes the town's map file, `data/gamemap/town.json5`, from the shapes of its parts (`python3 tools/town.py data/gamemap/town.json5`) |

### Code conventions

Each file is wrapped as `(pkg => { 'use strict'; … })(hc);` and adds what it provides to the `hc` namespace. `manifest.js` lists those names, so the loader can load files in dependency order. The game itself draws on one canvas for speed; everything around it (header, info panel, dialogs) is myt. All UI text comes from `i18n/en-US.js` via `myt.I18N`. The view files share mutable state (the camera, the hover cell and the current input mode) through `hc.view`.

The game rules only use `hex.dirs` (the neighbor offsets) and `hexDist()` (grid distance), so the hex geometry lives in `model/Grid.js`.

## License

MIT. See [LICENSE](LICENSE).
