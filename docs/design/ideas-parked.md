# Ideas parked
- Chess-like piece types via `steps()`: leapers (knight), sliders (rook, bishop). Both have hex equivalents (e.g. Gliński's hex chess). Open question: does a slider carry its subtree several cells, or only one?
- Varied enemy types (faster, different movement).
- Tools to make moving large swarms less tedious.
- An isometric view: rows squashed to 60%, the floor a unit thick, solids as raised hex prisms, holes as pits, pieces as upright tokens drawn back to front, clicks on tokens picking their cell. A prototype worked and showed promise, but would need a fair amount of work to feel good to play (readability of distances, solids hiding what's behind them, tuning), so it's set aside.
- **Long things lying down over more than one hex** (Maynard, 12-31, of a 3 m ladder): bulky items take one hex on the ground like anything else. They could lie across two or three, with a way they face. Everything asks what's on one cell (taking, sliding, burning, drawing), so it's a change to how items lie, for all bulky ones at once.
