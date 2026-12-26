# Rank (both sides)
- Each piece's rank = max(base, 1 + min(rank of its two highest-ranked children)); a missing child counts as 0. Base = 1. So a piece needs **two** children to rank up, and a full binary tree maximises rank but is the most fragile.
- HP, costs and spawn pressure come from **level** (see [Stats and combat](combat.md)), not rank, and how often a piece acts from its action points. Rank is how far a leader's boons reach (Maynard, 12-25: see [Boons](boons.md); it set how XP was shared), and is to go into the active powers to come.
- Ranks are recomputed whenever a piece is placed, spawned, destroyed, detached or attached.
