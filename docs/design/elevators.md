# Elevators

(`model/Elevators.js`, a module in Game; Maynard, 12-31: "a hex that goes up/down based on a timing pattern and/or a trigger".) Ground that moves straight up and down, with everything on it: a platform of one or more hexes.

- **In a map's file:** `"elevators":{"lift":{"stops":[-42.9, 0.3], "speed":6}}`, and in its layout's legend, `"elevator":"lift"` on its hexes (it's as high as its first stop: the entry's own height doesn't matter), and `"fixture":"lever", "works":"lift"` on what works it. Only on a map that's a layout, so far, not in a layout put in a cavern.
  - `stops`: how high it stops, meters, two or more. It goes along them from the first to the last, and back.
  - `speed`: meters a turn (3).
  - `waits`: how many turns it stands at a stop before it goes on by itself, a number, or a list, one for each stop; `null` (the default), till it's sent. So `5` is a **timing pattern**, `null` a **trigger** only, and `[null, 10]` **both**: sent up by a lever, it comes down by itself ten turns later.
  - `weight`: kg on it that send it to its last stop, where it stays while they're on it; with less, back to its first. Pieces with what they carry, what lies there, and fixtures with what's in them all count, so a chest can be pushed on to hold it. In place of `waits`.
  - `name`: what it's called ("platform").
- **It moves at a turn's end** (`tickElevators`), after what slides, in the live maps. What's on it goes with it: that's never a climb or a fall. Stepping onto it or off it is, as from any ground as high as it is then. Liquid on it, and round it, runs as it will.
- **A lever** (a fixture kind's `lever`; Use, from its hex or one next to it; `playerPullLever`), for an action:
  - on the platform, it sends it on to its next stop, or, while it's moving, back;
  - anywhere else, it calls it to the stop nearest as high as the lever, or, if it's there, sends it on.
  - Enemies don't pull them. They walk onto a platform as onto any ground.
- **Seen:** two grooves round each of its hexes (`RenderGL`'s `RINGS`). Pointed at, it says what it's doing, or when it will (`status-elevator-…`). The log says as it starts and stops, in sight. It's drawn gliding a turn's way (Maynard, 1-1; `ANIM.GLIDE_MS`, `Animation.glideFx`, `View.glideZ`), what's on it and the camera with it: gathering way from a stand, then on from wherever it's drawn as the next turn ends. The board's scene is made again each frame while it does.
- It can't be dug. Saved with its map (`GameMap.elevators`): where it is, where it's going, and how long it's stood; its hexes, by their terrain records' `elevator`.
- **Where there's one:** the lift by the foot of the slide to level 5, in the chasm's cave (see [Maps](maps.md)).
