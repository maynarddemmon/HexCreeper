# Enemy pathing and spawning
- A distance field is computed each enemy turn (radius 30 around your pieces, avoiding active harm, walls and holes), over the grid's neighbor directions and jumps over gaps (holes, harm): a step counts 1 and a jump 2 (it takes a turn, and the piece sits out the next), so jumping is never quicker than walking but crosses holes (and harm).
- Spawns: a random cell 6–9 steps from the core (a ring on either grid), the squad leader at least 4 steps from every player piece and the rest at least 2; never on a harm, a wall or a hole.
