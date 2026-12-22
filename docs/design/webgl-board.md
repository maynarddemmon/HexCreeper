# The board in WebGL

Maynard, 12-21: is there another way of drawing that's more reliable (tokens, fixtures, hexes and controls drawn in the wrong order), can do more, and isn't much slower? A prototype was as fast or faster at every zoom, with fog, on his machine, so it's how the board's drawn now. **Settings: "Draw the board with WebGL"**, or **Shift+G** on the board, flips it, to compare; once Shift+G has been pressed, the bottom right corner says how long frames take.

- **What it draws** (`js/hc/view/RenderGL.js`): the terrain, fixtures, ramps, what lies on the ground, spills, clouds, shadows, fog and highlights, and what's seen through level bridges. Pieces, links, lines, the golden path, effects and text are drawn on the board's canvas over it, by the code that drew them before.
- **Order**: each cell is a column and each fixture a mesh in one scene, and what's in front is settled for each pixel by the graphics card's depth buffer. Nothing's sorted, so there's no order to get wrong.
- **Level bridges**: the cells over there are put in the scene where they're seen. No window is cut out, and nothing on this side's drawn again among them (`Render.drawWindows`, `nearWindow`, `drawWithNear` and `outlineOf` do that for the canvas; with WebGL, `drawWindows` only draws the pieces and the lines over there). Which cells those are is found for the view and a margin round it (`region`), and again only when the view leaves that or something changes.
- **Shadows** are a picture of the scene from the light, so they fall on fixtures and sides too, at any zoom (the canvas draws none under 24 px a hex). The picture has a layer for each strength of shadow in the scene (what casts it's coverage; up to 6), so where two fall together the stronger shows, as the canvas merges them.
- **What lies on the ground**: coins and debris are meshes (`addStands`), so they lean as the camera moves; icons lie flat on a tile of their own just over the cell's top, so what hangs over its edge shows.
- **What's fiddly** (spills, icons on the ground, heal and harm tiles, teleporters) is drawn by the canvas's code, onto tiles of a big picture (the atlas), kept till it changes. If a scene wants more tiles than the atlas has room for (zoomed in on a fine screen, 64), they're made smaller, so less sharp, till they fit (`tileSize`). Bubbles are cut to their cell's liquid by its tile.
- **A liquid that covers its cell** (a river, a pool) needs no tile: it's the cell's color, its edges lit by the cell's shader (`RenderTerrain.fullSpillEdges`, which the canvas uses too).
- **Speed**: the scene stays on the graphics card, and is made again only when the world, what's seen or the highlights change (`View.draw`). Panning and zooming, and what only the time changes (`View.again`), don't make it again. `hc.glBoard.bench()` in the console times both ways at five zooms.
- **Zoom**: to 8 px a hex (16 on the canvas: `GL_BOARD.ZOOM_MIN`).
- **The canvas takes over** with no WebGL2, while its context is lost, and, for the rest of the visit, if drawing with it throws (the console says so).

- **The Inventory's seven hexes** (`drawCells`, for `Render.renderCells`) are a small scene of their own (`CELLS`; the board's is `BOARD`: each its cells, tiles, buffers and shadows' picture, `pictureOf`), drawn on a corner of the same WebGL canvas and copied, with nothing round them. What's near them toward the light is in it too, unseen, for its shadows.

**Tests** draw the board with WebGL if they're tagged `@webgl` (`test('…', {tag:'@webgl'}, …)`): those that look at its pixels. Without a graphics card it's slow, so the rest have no WebGL2 (`startGame`), and the canvas draws it.

**Next**: once it's been played with a while, the canvas's terrain, windows and order go, and the tests of those with them (`bridges-remote.spec`'s two of `View.drawn`); tests without the tag then draw no terrain.
