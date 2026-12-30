# Quests
(`model/Quests.js`, `data/quests/`; Maynard, 12-29; the plan, with the conversations to come, is `claude/dialog-quests-plan.md` in the project; its spec's `tests/quests.spec.mjs`.) One directed graph of nodes for the whole game, and one or more pointers into it. The nodes pointed at are what's active: they say what you're doing. A pointer moves along one of its node's exits once that exit's condition holds. There are no separate quests, and nothing's won or lost (the goals and penalties each map had are gone, 12-29): whatever of that there is falls out of the nodes. A game is over only once your character's dead.
- **The files**: `init.json5`'s `"quests"` lists them, each `data/quests/<id>.json5`, `{scratch, start, nodes}`, loaded before anything's played (`Maps.loadIndex`). All their nodes are one graph and their ids one set (lower case letters, digits and `_`), as are their scratch entries' names.
- **A node** (`quests.define`):
  - `title`: what it's called. One with no title is never shown or logged: somewhere to wait, or to split and join at.
  - `text`: what it's about.
  - `objectives`: `[{name, done}]`, things to do there, each shown as done or not (`done` is a condition). They're only shown; its exits say when it's left.
  - `exits`: `[{when, to, log, xp, set}]`, the ways on, tried in order: the first whose `when` holds is taken, as soon as it does. Without a `when`, a node with objectives is left once they're all done. `to` is a node's id or a list of them: with several the pointer splits, with none (`[]`) it's gone. `log` is why it was left, for the quest log and the combat log. What a node does as it's reached (the next three), an exit can as it's taken. **A node with no exits is the end of a thread** (Maynard, 12-29: it needn't say so): a pointer reaching it is done with at once, and it's in the log. One to stay at for good has an exit that never opens, `{"when":"false"}`.
  - `xp`, `set`: what reaching it does: XP to your character, and scratch entries set, `{"scratch.<name>":expression}`, in order, each worked out once.
  - `gold`, `give`, `take` (Maynard, 12-30): what your character gets, and gives up. `gold` is a number or an expression, below 0 taken; `give` a list of items, as a fixture's or a shop's (what it can't carry is at its feet); `take`, `{"wormwood":3}`, as many as it has (what's in a thing that's taken, but a liquid, is still your character's). The combat log says what changed hands. Gold got this way isn't gold found (`goldFound`).
  - `message`, `talk` (Maynard, 12-29: "start the game with a narrative message… then auto open the conversation dialog"): `message` is text, or `{title, text}`, shown in a dialog as the node's reached; `talk` is a person's id (see [Talks](talks.md)): your character's conversation with them opens, after any message, if they're near enough.
- **Start**: a file's `start` lists the nodes a game begins at. A start node a saved game hasn't reached is started when it loads, so a thread added to the data reaches a game under way.
- **Two pointers on one node are one**: a node is pointed at or it isn't, and reaching one that's active does nothing more.
- **Scratch** (Maynard: "a shared scratch space that can hold booleans, numbers, strings"): somewhere for the data to keep state of its own. Each entry is declared, with the value it starts as, in any file's `"scratch"`. One set of names, so start each with what it's about. Conversations share it: that's how talking to somebody moves a pointer.
- **Text** (titles, text, objectives' names, exits' logs): a string, or a list of phrases joined by spaces, each a string or `{text, shown}` (or `hidden`: one or the other), there only while its condition holds. A string may have expressions in braces, each filled in with what it comes to: `"{min(offered('caverns_1', 'temple/altar', 'blood'), 50)}/50 mL"`.
- **Conditions and expressions** are [Maps](maps.md)' expression language (`model/Expr.js`), which has paths, names joined by dots, for this. They can read:

| | |
|---|---|
| `scratch.<name>` | A scratch entry |
| `quests.<id>.active`, `.done`, `.count` | A node: pointed at now; reached and since left; how many times it's been reached |
| `party.size`, `party.level`, `party.room` | How many pieces are yours, the highest level among them, and how many more followers you can have |
| `pc.name`, `.level`, `.species`, `.background`, `.gold`, `.str`… | Your character: its name, level, species and first background (their ids), and stats |
| `pc.core` | Whether that's who it is: in a conversation, `pc` is whoever of yours is talking |
| `turn`, `day`, `gold`, `kills`, `piecesLost`, `followersJoined`, `goldFound` | The game's |
| `on(map)` | Whether your character's on that map |
| `seen(map, name)` | Whether you've seen what's named on a map: a level bridge or a teleporter by its id, or a place. Without fog, whatever's there |
| `distance(map, name)` | How many hexes your character is from it (the nearest cell of it), as the crow flies, seen or not: `distance('town', 'cave_mouth') <= 5`. In a conversation, the one talking. Infinity if there's nothing by that name, or its map isn't in play |
| `offered(map, place, liquid)` | mL of a liquid poured on the fixture at a place |
| `sanctified(map, place)` | Whether the altar at a place is |
| `destroyed(map, place)` | Whether the fixture at a place has been: there's none now, or only what one leaves (a broken door, a stump). False if there's no such place, or its map isn't in play. On a map laid out by hand a place is named in its legend: the town's `"K":{"place":"cave_fissure", …}`, the creeper fissure below the cave mouth |
| `carried(kind)` | How many of an item kind your pieces carry |
| `has(kind)`, `skill(id)`, `trait(id)` | How many of an item kind your character carries, its value with a skill, and whether it has a trait |
| `min`, `max`, `abs` | |

  A name nothing has (a scratch entry that isn't declared, a node, an item, a skill or a trait that isn't there, a field a node hasn't) is a mistake in the data, said in the console as the game loads; the node it's in is left out, and exits to it. A map that isn't in play has nothing seen on it.
- **Kept current** (`Game.settleQuests`): the active nodes' exits are tried when a game starts or is loaded, after everything you do (`afterPlayerAction`) and as each turn ends, over and over till no pointer moves (50 times at most: past that the graph is going round in a circle, and a warning says so). Maynard: quests "change at random times in response to changes in the game world", so a node's state stays current while it's sat at. TimeCorps watches what an expression reads; this game's state is plain data, so it's asked.
- **What a game keeps** (`questsToObj`, `questsFromObj`): only state. Each node's (`Game.questNodes`: `{id:{active, done, count, at}}`), the scratch values (`Game.scratch`) and the log (`Game.questLog`: `[{node, title, at, left, why}]`, each node reached that has a title, with the turn, and once it's left when and why, in the words of the time). The graph stays the data's, so a node put right reaches a saved game; a node or scratch entry a save has that's gone is dropped. A game saved before there were quests starts them as a new game does.
- **Where they show**:
  - **The info panel** lists the titles of the active nodes under the map's name, after "Quests" (`InfoPanel`'s `QuestBtn`s; titles only: Maynard). One clicked opens the Quests tab.
  - **The Quests tab** of the character sheet (Maynard; Q there, Shift+Q on the board, Quests in a piece's menu; `SheetPages.js`'s `QuestsPage`), the same whoever's selected: each active node with its text and its objectives, ✓ or ○; then the log, newest first, so you can see what led to what.
  - **The combat log** says a node reached that has a title (*New quest: …*) and why one was left (its exit's `log`).
- **The first thread** (`data/quests/start.json5`): in the town, **Hear the old man out** (it shows *You awake from a deep sleep…*, then opens the conversation with Zem: see [Talks](talks.md)), till he's asked you (`scratch.zem_asked`); **Find the cave north of town** (Maynard's example; its words the town's old goal's), 25 XP once your character's close to the cave mouth (`distance`; Maynard, 12-30: it was as soon as it was seen); **Tell Zem what you found** (his "Report back to NPC X"), 25 XP once you have (`scratch.zem_told`); **Find the altar in the Upper Caverns**, 25 XP; then **Sanctify the altar in the Upper Caverns**, with how much blood is on it, 50 XP. A game begun on another map has no quests.
- **The tests** play with no quests (`tests/helpers.mjs` serves an empty file for each), unless they ask for the real data; those of quests define their own graph (`hc.quests.define`). Those of the game's own go by its nodes' ids, not by its words or numbers, so these can change without them.
- **To come**: more for a condition to ask (named enemies killed, maps entered).
