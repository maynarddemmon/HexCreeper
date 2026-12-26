# People
(`model/People.js`; Maynard, 12-26.) Pieces that are neither yours nor enemies (`piece.owner` is `'person'`, drawn green), standing about, to talk to. For now, the adventurers for hire in the tavern (see [Followers](followers.md)); talk that goes by choices (dialog trees), and people like Maynard's Dirk, are to come.
- **Talking**: a step into one, from next to them, that can reach them (`personAt`; `App.stepInto`). Pointing at one says who they are, and if they're for hire, what they think of the piece selected.
- **Nobody fights them, and nothing hurts them**, for now. `isFoe` says who's on opposite sides, and a person's on none, so no blow, shot, flanking or enemy's plan goes for them. `Game.mapPieces`, which hazards, bursts, winds, needs, effects and action points go by, leaves them out; and `Game.damage`, `Harms.dealHarm` and `Effects.addEffect` do nothing to them.
- **In the way**: as any piece; routes go round them.
