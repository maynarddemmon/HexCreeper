# Ladders

(`model/Ladders.js`, a module in Game; Maynard, 12-31: "getting down, picking up the ladder (holding it) then placing it against the wall".) A ladder is an item and, set up, a fixture: the kind of each names the other (`"ladder"` in `items.json5` and `environs.json5`).

- **Carried:** in a hand. It's `bulky`, so no pack takes it; 6 kg and 8 liters.
- **Set up** (**Set up the Ladder…**, Shift+U, in the menu only while a piece holds one; mode `ladder`, `BoardModes.js`): an action, choosing a hex next to the piece that's at least a third of the ladder's height up (Maynard, 12-31), a meter. It stands on the piece's own hex, leaning on that. Or from above, choosing a hex that much lower, it's let down onto it, if its top is within the piece's reach there. Not where there's another fixture, on a slide, or in water to swim in. The status line says what's left to climb, and the chance. From the Inventory too (Maynard, 12-31): **Set up…** on the ladder's card, then the hex, lit, or its name under [something]; at once if there's only one it could be, and off, saying why, if there's none or it isn't in a hand.
- **What it does** (`ladderCut`, `climbOf`): a climb between its hex and the one it leans on, up or down, is as if the wall were lower by its height, 3 m (Maynard, 12-31): the Climbing check, what the step costs, how long it tires, and how far a fall is. With no more than a step left, it's no climb. Anyone can use it, enemies too, and routes go by it; one that reaches the top gets up a wall that can't be climbed. Knockback, swaps and jumps don't use it.
- **Not with a pole** (Maynard, 12-31: "You can't combine the benefits of a ladder with those of a pole used for climbing"): a piece with a pole in its hand climbs by whichever leaves it less.
- **Taken down** (**Take down the ladder**, a Use action, and in the Inventory on the ladder's row on its hex): from its hex or one next to it, or from above if its top is in reach, so it can be pulled up after you. It goes to a free hand; with none, it's laid down where the piece stands. It's the same ladder (`item` on the fixture).
- It can be broken (6 HP) and burns, and then it's gone.
- **Drawn** (shape `ladder`, `RenderCells.ladderOf`): two rails and a rung each third of a meter, leaning toward what it faces.
- **Where there's one:** on the shelf by the pool under the chasm's cave (see [Maps](maps.md)).
- **To come:** woodworking, once it's a skill, makes them (Maynard, 12-31). Lying down it takes one hex, like anything: see [Ideas parked](ideas-parked.md).
