# Pushing and pulling

(`model/Hauling.js`, a module in Game; Maynard, 12-31: "push/pull for fixtures. It should be a strength check against the weight of the fixture plus the weight of its contents.") A piece of yours can move something loose next to it a hex, for an action: **Push or Pull…** (P), in its menu while there's something there to move.

- **What moves:** a fixture whose kind is `loose`, which slides too (see [Slides](slides.md)): chests, cabinets, tables, braziers, what's left of a door or a barricade. Not what's built in or grew there.
- **Push:** it goes to one of the three hexes on its far side, and the piece steps after it, onto where it was, if it can do that safely. **Pull:** the piece backs onto one of the three hexes behind it, and brings it onto where it was standing.
- **The check:** a d100 against the `haulChance` rule, of the piece's stats, the weight (kg: its kind's `weight`, in grams in `environs.json5`, and everything in it), how far up it's going, and how slick it is there. At strength 10: 85% for an empty chest (40 kg), 50% for 75 kg, 25% for 100, none from 125. Pulling's a quarter less likely than pushing (Maynard, 12-31): 63% for that empty chest. Slick ground helps, going up doesn't. Failed, the action's spent and nothing moves.
- **Where to:** open ground with nobody and no other fixture on it, no more than the piece's own step up, any way down. Into a hole, it's gone, with everything in it (the status line says so first). Onto a slide, it goes down it at the turn's end. Not through a level bridge, nor onto a bridge's deck (that's a fixture).
- Something hidden there, a trap or somebody lying in wait, is found by it, and stops it.
- Not lying prone, pinned or overloaded. Enemies don't do it.
- **On the board** (mode `haul`, `BoardModes.js`): with one thing to move, it's chosen already; with more, click which. Then click where: past it to push, behind the piece to pull. The status line says the chance, and what it weighs.
