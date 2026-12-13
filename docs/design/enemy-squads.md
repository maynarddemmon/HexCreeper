# Enemy squads
- Squads are link trees shaped as binary trees (piece i links to piece ⌊(i−1)/2⌋), so a squad of 3 has a rank-2 leader, 7 a rank-3 leader.
- A squad's pieces act with their own **action points**, as yours do (see [Action points](action-points.md)). Moving a squad piece carries everything linked below it, and group attacks work the same as the player's.
- Killing a squad's leader lets the pieces linked to it go, each the top of its own squad with what's below it, unless its group's `parentDeath` is `"death"` (see [Named enemies](named-enemies.md)): then it destroys the whole squad, and every destroyed piece counts as a kill (and gives its XP). The squad AI counts losing a piece as losing only it, or it and what's below it, by the same (`SquadAI.planSquad`: `expose`).
