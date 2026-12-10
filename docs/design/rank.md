# Rank (both sides)
- Each piece's rank = max(base, 1 + min(rank of its two highest-ranked children)); a missing child counts as 0. Base = 1. So a piece needs **two** children to rank up, and a full binary tree maximises rank but is the most fragile.
- HP, costs and spawn pressure come from **level** (see [Stats and combat](combat.md)), not rank, and how often a piece acts from its action points. Rank sets how XP is shared along links (see [XP sharing](combat.md)); more rank-based features are to come.
- Ranks are recomputed whenever a piece is placed, spawned or destroyed.
