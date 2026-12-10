# Enemy pressure (tied to player level)
(The "proximity" spawn generator.)
- **L = your highest piece level.** The turn count doesn't drive difficulty (an optional clock ramp exists, off by default).
- A wave arrives every 3 turns with **base + perLevel × (L − 1)** enemies = **1, 3, 5, 7, 9…** at level 1, 2, 3, 4, 5. They're creepers.
- The wave is split into squads of the **squad cap or one less**, where squad cap = **L + 1** (max 8).
- 3 single enemies at the start.
