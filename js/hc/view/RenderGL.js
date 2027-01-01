(pkg => {
    'use strict';
    
    /*  The board's terrain and fixtures, drawn with WebGL2 (Maynard, 12-21; since 12-22 the
        only way they're drawn: the canvas's own was taken out). Everything else (pieces,
        links, lines, effects, text) is drawn on the board's canvas over it. Without WebGL2,
        the board says so in their place (see sayWhy); the scene's still made, so the
        pointer finds what's there.
        
        The board is a scene: each cell a column (one hex prism, drawn many times over with
        each cell's own heights and colors), each fixture a mesh, and a camera over the
        middle of the view (View.worldToScreen's, as a matrix). What's in front is settled a
        pixel at a time (the depth buffer), so nothing's sorted: a door reaching over the
        next cell, a boulder by a wall, a ramp over a stream are all just where they are.
        What's seen through a level bridge is put in the scene where it's seen (its cells
        moved by the bridge's offset, in place of the cells here), so there's no window to
        cut out. (Its shaders: RenderShaders.js.)
        
        The scene is kept on the graphics card, and made again only when what's in it may
        have changed (see stale); panning and zooming only move the camera. The shadows are
        a picture of the scene from the light (each pixel how high what the light meets there
        is), looked up as each pixel's drawn, so they fall on fixtures and sides too.
        
        What's fiddly to draw and flat (spills, icons lying on the ground, heal and harm
        tiles, teleporters) is drawn on a canvas (see RenderCells.js and RenderTerrain.js),
        once, onto a tile of a big picture (the atlas), and put on the cell's top. Coins and
        debris stand up, so they're meshes, and lean as the camera moves; their outlines are
        lines, as wide on the screen at any zoom (see LINE_VS).
        
        The Inventory's hexes are a small scene of their own, drawn the same way (see
        drawCells). */
    const V = pkg.view,
        {game, cam, css, cellZ, heightOf, cutZ, focusZ, scaleAt, worldToScreen, screenToWorld} = V,
        {
            cfg, FIXTURE_FEATURE, clamp, TERRAIN_STEPS_PER_METER:STEPS
        } = pkg,
        {SHADOW, PERSPECTIVE, GRID_MIN_SIZE, BUBBLES, ANIM} = cfg,
        K = pkg.renderKit,
        {TILE_SPAN, SHADOW_LEVELS, GLOWS_MOST, PROGRAMS} = pkg.renderShaders,
        {
            CORNERS, NORMALS, HEX_APOTHEM, HEX_RADIUS, dataColor, rgbaOf, shadowDir, shadowLight, shadowSign, solidFillAlpha,
            dirAngle, SCONCE, footprintsOf, turning
        } = K,
        
        // The atlas (see tileFor): how big it is, px; and the least and most a hex on one of its
        // tiles is drawn at, px
        BOARD_ATLAS = 4096,
        CELLS_ATLAS = 1024, // (and the Inventory's hexes': see drawCells)
        TILE_MIN = 12,
        TILE_MAX = 400,
        
        // Lights (see glowsNow): how long one that waxes and wanes takes to come to a turn's
        // brightness; how far above what gives it off one is, m, or one lying on the ground, or
        // up a piece that carries it, of its height; and how wide its haze is, of its radius
        WAVE_MS = 900,
        GLOW_UP = 0.35, GLOW_LYING = 0.2, GLOW_CARRIED = 0.6,
        HALO_WIDE = 0.8,
        // How fast more lava's more light (see layWarmth)
        WARM_MUCH = 0.35,
        
        // How many cells past the edges of the view the scene has, at least, and as a share
        // of the view: how far it can be panned before it's made again
        MARGIN = 4,
        MARGIN_SHARE = 0.15,
        
        // How big a square the Inventory's hexes are drawn on, in hexes (more than they are:
        // what's high leans out); and how far from the piece what casts a shadow on them may be
        CELLS_ACROSS = 6,
        CASTERS_REACH = 9,
        NO_PORTAL = new Map(),
        
        // Bubbles on running water (see layBubbles): SIZE, how big one is at its biggest,
        // across (world units: a cell is one across; none drawn where that's less than a
        // pixel); LIFE, how long one lasts (s, give or take a quarter), and DRIFT, how far it
        // drifts in that at the most (a share of a cell: faster, it lasts less); SLOWEST, the
        // slowest it drifts (cells a second: slower, none, as in a pool); SPREAD, how far from
        // the middle of its cell, at the most, the middle of its drift is; COUNT, how many
        // there are on a cell, and MORE, with at least MORE_MM a turn running through it;
        // LEAST, the least running through a cell that has them (mm a turn); TINT, how much
        // of the liquid's color they are (the rest white), and ALPHA, how strong at their
        // biggest
        BUBBLE = {
            SIZE:0.06, LIFE:2, DRIFT:0.5, SLOWEST:0.03, SPREAD:0.18, COUNT:2, MORE:3, MORE_MM:1, LEAST:0.05, TINT:0.35, ALPHA:0.8
        },
        // Bubbles swelling and popping on what bubbles (see layBoils; Maynard, 12-30: a slime
        // puddle), COUNT of them on it at the most, each in its turn: SIZE, how big one gets,
        // across (world units), LESS, how much smaller some are; LIFE, how long from one to the
        // next in its place (s, give or take a quarter), of which it swells for SWELLS of it,
        // pops, a ring going out to WIDER its size, for POPS, and is gone for the rest; REACH,
        // how far out toward the edge they are; TINT, how much of its color (its glow's, if it
        // glows) they are (the rest white); LIT, how bright they are at the least, in the dark (what bubbles glows); ALPHA,
        // how strong. AS, what a point's tile is to say it's one of these (see DOT_FS)
        BOIL = {COUNT:6, SIZE:0.2, LESS:0.55, LIFE:2.8, SWELLS:0.68, POPS:0.12, WIDER:1.45, REACH:0.85, TINT:0.6, LIT:0.9, ALPHA:0.9, AS:-2},
        /*  What's in the air over a cell (see layPuffs; Maynard, 12-23), drawn as PUFFS soft
            round puffs of it: SIZE, how big each is (m across), and MORE, how much bigger
            some are; SPREAD, how far from the cell's middle they are; LOW and HIGH, how far
            up over its ground; OVER, from how far up they're over the pieces there, in place
            of under them; DRIFT, how far each wanders, and PACE, how fast; DENSE, how much of
            the ground, and OVERS, of the pieces, the thickest hides; TURN_MS, how long it
            takes to come to what a turn's made of it. */
        PUFF = {
            PUFFS:5, SIZE:1.45, MORE:0.4, SPREAD:0.42, LOW:0.2, HIGH:1.7, OVER:1, DRIFT:0.14, PACE:0.35, DENSE:0.88, OVERS:0.5, TURN_MS:450
        },
        PUFF_FLOATS = 10,
        // Fire (see layPuffs; Maynard, 12-23), drawn as FLAMES small puffs of it a cell, as PUFF
        // has them, leaping JUMP m up and down PACE times a second or so, swaying SWAY m and
        // swelling by PULSE of its size as it does (all of it slower and less than it was, its
        // ragged edge's CHURN too, in RenderShaders.js: Maynard, 12-23); AS, what a puff's light
        // is to say it's a flame, and gives its own; LEAST, the least there is of it to be seen, %
        FLAME = {FLAMES:9, SIZE:0.5, MORE:0.35, SPREAD:0.4, LOW:0.1, HIGH:1.1, OVER:0.75, JUMP:0.07, PACE:0.6, SWAY:0.03, PULSE:0.07, AS:2, LEAST:6, LIGHT:5},
        // Winds (see layPuffs, Winds.js; Maynard, 12-23): a steady one's STREAKS a cell, each LONG
        // cells long, crossing it PACE times a second or so, LOW to HIGH m over it, as strong as
        // DENSE; an updraft's RINGS, each rising from DEEP m under where it holds you to OVER m
        // above, RISE times a second or so, growing as it goes, as strong as BRIGHT; one dying
        // down, or still, DYING or STILL of that; and its hex, as strong as HEX, or with a mark
        // on it (a step you could take), MARKED, in the mark's color. A wind that carries you
        // off (a teleporter's look: see Teleporters.js), SHAFT rings, from the ground to
        // SHAFT_TO m up, SHAFT_WIDE across at the foot and the top, going UP or DOWN, in those
        // colors. AS, what a puff's light is to say it's a streak, a ring, or a hex
        WIND = {STREAKS:2, LONG:1.15, PACE:0.55, LOW:0.15, HIGH:1.1, DENSE:0.42, COLOR:[0.9, 0.95, 0.97],
            RINGS:4, BRIGHT:0.36, DEEP:2.5, OVER:0.5, RISE:0.32, DYING:0.5, STILL:0.12, HEX:0.12, MARKED:0.5,
            SHAFT:6, SHAFT_TO:3.4, SHAFT_WIDE:[0.95, 0.6], SHAFT_PACE:0.28, SHAFT_BRIGHT:0.36, UP:[0.72, 0.95, 0.78], DOWN:[0.62, 0.74, 1], AS_STREAK:3, AS_RING:4, AS_HEX:5},
        // A signpost's boards (see addFixture, Signs.js; Maynard, 12-24): how far each reaches
        // out from the pole's middle (world units), how high it is (m), and how thick
        SIGN = {LONG:0.56, HIGH:0.24, THICK:0.038},
        // What a fixture holds (see addFixture): its pool, full, this much of its top across,
        // and at least this strong (a see-through fluid's too, so it shows on stone)
        HELD_SIZE = 0.85,
        HELD_MIN_ALPHA = 0.7,
        // A slide's chevrons (see chevronOf; Maynard, 12-31: "bands shifted a little lighter and
        // darker"): how much lighter and darker they are where nothing slides, and at the
        // slowest and the fastest, of its color
        CHEVRON = {STILL:0.06, LEAST:0.14, MOST:0.34},
        // An elevator's rings (see Elevators.js; the shader's: AS its way down, past a slide's
        // hours), and how strong they are, of 1; and a pressure plate's
        RINGS = {AS:13, STRONG:0.55, PLATE:14},
        // The furthest below the focus that more's drawn round the view for (see viewRect), m
        DEEPEST = 30,
        // How thick a ramp's or a bridge's deck is (see addDeck), in meters
        DECK_THICK = 0.15,
        
        FLOATS = 10,           // of a cell: i_at, i_downA, i_downB
        CELL_BYTES = FLOATS * 4 + 16 + 8 + 4 + 4 + 4,
        MESH_BYTES = 12 + 4 + 4 + 4 + 8 + 4 + 4,
        DOT_BYTES = 16 + 4 + 8,
        LINE_BYTES = 12 + 12 + 4 + 4 + 4,
        
        // ---- State ----
        // it: {gl, canvas, programs, buffers...}; null till it's first asked for, false if it
        // can't be, or while it's lost (see setUp). error: what went wrong the last time it
        // was drawn, if anything did (see drawOrSay)
        // above: draws what's over the pieces, while the board's being drawn; cloudy: whether
        // there's any (see drawClouds)
        S = {it:null, error:null, above:null, cloudy:false},
        /*  What's drawn, each its own scene and tiles: the board, and the Inventory's hexes (see
            drawCells). P is the one being drawn (see drawingOf), scene and tiles its own:
            the scene as it was made: {key, x, y (its middle), rect ([x0, y0, x1, y1], world),
            cells, prisms (for the pointer), bars, flows, boils, turning, zLow, zHigh, shown (how
            many of its cells, solids and clears are seen: the rest only cast shadows)}; the
            atlas's tiles (see tileFor): atlas, its size, px; wants, how many the scene
            being made has asked for; wanted, how many the last one did. parts: what it has on
            the graphics card (see partsOf). */
        pictureOf = atlas => ({
            scene:{key:null, stale:true, cells:0},
            tiles:{at:new Map(), size:0, px:0, cols:0, next:0, free:[], over:false, wants:0, wanted:0, atlas},
            parts:null
        }),
        BOARD = pictureOf(BOARD_ATLAS),
        CELLS = pictureOf(CELLS_ATLAS),
        // How long the board's scene took to make, last time, ms (see bench)
        meter = {built:0};
    let P = BOARD, {scene, tiles} = P;
    
    // Runs fn drawing picture p (see pictureOf), and returns what it does
    const drawingOf = (p, fn) => {
        const was = P;
        ({scene, tiles} = P = p);
        try {
            return fn();
        } finally {
            ({scene, tiles} = P = was);
        }
    };
    
    // ---- Setting up ----
    const compile = (gl, vs, fs) => {
        const program = gl.createProgram();
        for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, text);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
            gl.attachShader(program, shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        const at = {};
        for (let i = 0, n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i < n; i++) {
            const {name} = gl.getActiveUniform(program, i);
            at[name.replace('[0]', '')] = gl.getUniformLocation(program, name);
        }
        return {program, at};
    };
    
    // A cell's column: its top (from its middle), then each side, [x, y, part, side] a point
    const COLUMN = (() => {
        const out = [];
        for (let e = 0; e < 6; e++) {
            const a = CORNERS[e], b = CORNERS[(e + 1) % 6];
            out.push(0, 0, 0, e, ...a, 0, e, ...b, 0, e);
        }
        for (let e = 0; e < 6; e++) {
            const a = CORNERS[e], b = CORNERS[(e + 1) % 6];
            out.push(...a, 1, e, ...a, 2, e, ...b, 1, e, ...b, 1, e, ...a, 2, e, ...b, 2, e);
        }
        return new Float32Array(out);
    })();
    
    const setUp = () => {
        const canvas = document.createElement('canvas'),
            gl = canvas.getContext('webgl2', {antialias:true, alpha:true, powerPreference:'high-performance'});
        if (!gl) return false;
        const it = {gl, canvas, scratch:document.createElement('canvas'), overhead:document.createElement('canvas')};
        try {
            for (const [name, [vs, fs]] of Object.entries(PROGRAMS)) it[name] = compile(gl, vs, fs);
            it.nothing = gl.createVertexArray(); // (a halo's point has no buffer)
        } catch (err) {
            console.error('WebGL board', err);
            return false;
        }
        it.scratchCtx = it.scratch.getContext('2d');
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        canvas.addEventListener('webglcontextlost', e => {
            // (The board goes without till it's back, as a rule at once)
            e.preventDefault();
            S.it = false;
            V.draw();
        });
        canvas.addEventListener('webglcontextrestored', () => {
            S.it = null;
            V.draw();
        });
        return it;
    };
    
    /*  What the picture being drawn (P) has on the graphics card, made the first time, and
        again if that's lost: its buffers, and how each is read, its atlas, and its
        shadows' (see shadowPicture). */
    const partsOf = () => {
        const it = S.it, {gl} = it;
        if (P.parts?.it === it) return P.parts;
        const buffer = () => gl.createBuffer(),
            attr = (at, n, type, stride, offset, {normal = false, each = 0, whole = false} = {}) => {
                gl.enableVertexAttribArray(at);
                if (whole) {
                    gl.vertexAttribIPointer(at, n, type, stride, offset);
                } else {
                    gl.vertexAttribPointer(at, n, type, normal, stride, offset);
                }
                gl.vertexAttribDivisor(at, each);
            };
        const parts = P.parts = {it, shadowSize:0, warm:gl.createTexture(), cellBuffer:buffer(), meshBuffer:buffer(), tokenBuffer:buffer(), dotBuffer:buffer(), cellShape:gl.createVertexArray(),
            meshShape:gl.createVertexArray(), tokenShape:gl.createVertexArray(), dotShape:gl.createVertexArray(), lineBuffer:buffer(), lineShape:gl.createVertexArray(),
            puffBuffer:buffer(), puffShape:gl.createVertexArray()};
        // (Nothing's on it yet)
        scene.key = null;
        scene.stale = true;
        tiles.px = 0;
        
        gl.bindVertexArray(parts.cellShape);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
        gl.bufferData(gl.ARRAY_BUFFER, COLUMN, gl.STATIC_DRAW);
        attr(0, 4, gl.FLOAT, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, parts.cellBuffer);
        const each = 1, normal = true, n = CELL_BYTES;
        attr(1, 4, gl.FLOAT, n, 0, {each});
        attr(2, 3, gl.FLOAT, n, 16, {each});
        attr(3, 3, gl.FLOAT, n, 28, {each});
        attr(4, 4, gl.UNSIGNED_BYTE, n, 40, {each, normal});
        attr(5, 4, gl.UNSIGNED_BYTE, n, 44, {each, normal});
        attr(6, 4, gl.UNSIGNED_BYTE, n, 48, {each, normal});
        attr(7, 4, gl.UNSIGNED_BYTE, n, 52, {each, whole:true});
        attr(8, 2, gl.FLOAT, n, 56, {each});
        attr(9, 4, gl.UNSIGNED_BYTE, n, 64, {each, normal});
        attr(10, 4, gl.UNSIGNED_BYTE, n, 68, {each, normal});
        attr(11, 2, gl.UNSIGNED_BYTE, n, 72, {each, whole:true});
        
        for (const [shape, from] of [[parts.meshShape, parts.meshBuffer], [parts.tokenShape, parts.tokenBuffer]]) {
            gl.bindVertexArray(shape);
            gl.bindBuffer(gl.ARRAY_BUFFER, from);
            attr(0, 3, gl.FLOAT, MESH_BYTES, 0);
            attr(1, 4, gl.BYTE, MESH_BYTES, 12, {normal});
            attr(2, 4, gl.UNSIGNED_BYTE, MESH_BYTES, 16, {normal});
            attr(3, 4, gl.UNSIGNED_BYTE, MESH_BYTES, 20, {normal});
            attr(4, 2, gl.FLOAT, MESH_BYTES, 24);
            attr(5, 1, gl.FLOAT, MESH_BYTES, 32);
            attr(6, 4, gl.UNSIGNED_BYTE, MESH_BYTES, 36, {normal});
        }
        
        gl.bindVertexArray(parts.dotShape);
        gl.bindBuffer(gl.ARRAY_BUFFER, parts.dotBuffer);
        attr(0, 4, gl.FLOAT, DOT_BYTES, 0);
        attr(1, 4, gl.UNSIGNED_BYTE, DOT_BYTES, 16, {normal});
        attr(2, 2, gl.FLOAT, DOT_BYTES, 20);
        
        gl.bindVertexArray(parts.lineShape);
        gl.bindBuffer(gl.ARRAY_BUFFER, parts.lineBuffer);
        attr(0, 3, gl.FLOAT, LINE_BYTES, 0);
        attr(1, 3, gl.FLOAT, LINE_BYTES, 12);
        attr(2, 4, gl.BYTE, LINE_BYTES, 24, {normal});
        attr(3, 4, gl.UNSIGNED_BYTE, LINE_BYTES, 28, {normal});
        attr(4, 4, gl.BYTE, LINE_BYTES, 32, {normal});
        
        gl.bindVertexArray(parts.puffShape);
        gl.bindBuffer(gl.ARRAY_BUFFER, parts.puffBuffer);
        attr(0, 4, gl.FLOAT, 4 * PUFF_FLOATS, 0, {each});
        attr(1, 4, gl.FLOAT, 4 * PUFF_FLOATS, 16, {each});
        attr(2, 2, gl.FLOAT, 4 * PUFF_FLOATS, 32, {each});
        gl.bindVertexArray(null);
        
        parts.atlas = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, parts.atlas);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, tiles.atlas, tiles.atlas);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
            [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        return parts;
    };
    
    /*  The picture of the scene from the light (see LIGHT), n px across: how high what the
        light meets first is, in layers, one for each strength of shadow there is (as strong as
        what casts it covers its cell: its coverage). In one picture, a tree over a bank
        would hide it, so where both keep the light off, the ground had the tree's weaker
        shadow (Maynard, 12-21). */
    const shadowPicture = (parts, n, layers) => {
        if (parts.shadowSize === n && parts.shadowLayers >= layers) return;
        const {it} = parts, {gl} = it, kind = gl.TEXTURE_2D_ARRAY;
        gl.deleteTexture(parts.depths ?? null);
        parts.depths = gl.createTexture();
        gl.bindTexture(kind, parts.depths);
        gl.texStorage3D(kind, 1, gl.DEPTH_COMPONENT16, n, n, layers);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
            [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(kind, k, v);
        if (!it.fromLight) {
            it.fromLight = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, it.fromLight);
            gl.drawBuffers([gl.NONE]);
            gl.readBuffer(gl.NONE);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
        parts.shadowSize = n;
        parts.shadowLayers = layers;
    };
    
    /*  The layers for shadows as strong as cells and meshes (each a set of strengths, of 255)
        cast: [{from, to (what's stronger than from, up to to, is in it), cells, meshes (whether
        any are)}], the strongest first. No more than SHADOW_LEVELS: those nearest each other
        share one, as strong as the stronger. */
    const shadowLevels = (cells, meshes) => {
        const tos = [...new Set([...cells, ...meshes])].filter(v => v > 0).sort((a, b) => b - a);
        while (tos.length > SHADOW_LEVELS) {
            let at = 1;
            for (let i = 2; i < tos.length; i++) if (tos[i - 1] - tos[i] < tos[at - 1] - tos[at]) at = i;
            tos.splice(at, 1);
        }
        return tos.map((to, i) => {
            const from = tos[i + 1] ?? 0, any = set => [...set].some(v => v > from && v <= to);
            return {from, to, cells:any(cells), meshes:any(meshes)};
        });
    };
    
    // ---- The atlas ----
    /*  How big the atlas's tiles are to be, {size (a hex on one, px), px (one across)}: as big
        as the zoom needs, a hex on one as big as it's drawn, or up to half again (by steps, so
        zooming a little doesn't draw them all again); but smaller, so less sharp, if as many
        as the scene last wanted (tiles.wanted) wouldn't fit. */
    const tileSize = () => {
        const want = clamp(cam.size * 1.05, TILE_MIN, TILE_MAX / V.dpr),
            sized = size => ({size, px:Math.ceil(size * TILE_SPAN * V.dpr)});
        let at = sized(Math.min(TILE_MAX / V.dpr, TILE_MIN * 2 ** (Math.ceil(2 * Math.log2(want / TILE_MIN)) / 2)));
        while (Math.floor(tiles.atlas / at.px) ** 2 < tiles.wanted && at.size > 2) at = sized(at.size / Math.SQRT2);
        return at;
    };
    const sizeTiles = () => {
        const {size, px} = tileSize();
        if (px !== tiles.px) {
            Object.assign(tiles, {size, px, cols:Math.floor(tiles.atlas / px), next:0, free:[], over:false});
            tiles.at.clear();
        }
    };
    
    /*  Where the tile for cell (x, y) is in the atlas, [u, v], what draw(c, cx, cy, s) draws on
        it (c: its context, (cx, cy) the cell's middle, s px a hex; the view's camera over
        the cell, at height z) put there, unless it's there already and same (a list of
        what it was drawn from) is as it was; [-1, -1] if there's no room, or no WebGL2. */
    const tileFor = (key, x, y, z, same, draw) => {
        if (!S.it) return [-1, -1];
        let tile = tiles.at.get(key);
        if (!tile) {
            const slot = tiles.free.pop() ?? tiles.next++;
            if (slot >= tiles.cols * tiles.cols) {
                tiles.next--;
                tiles.over = true;
                tiles.wants++;
                return [-1, -1];
            }
            tiles.at.set(key, tile = {slot, same:null});
        }
        if (tile.used !== scene.builds) tiles.wants++;
        tile.used = scene.builds;
        const u = tile.slot % tiles.cols * tiles.px, v = Math.floor(tile.slot / tiles.cols) * tiles.px;
        if (!same || !tile.same || same.length !== tile.same.length || same.some((q, i) => q !== tile.same[i])) {
            const {gl, scratch, scratchCtx:c} = S.it, {atlas} = partsOf(),
                [wx, wy] = pkg.hex.center(x, y);
            if (scratch.width !== tiles.px) scratch.width = scratch.height = tiles.px;
            c.setTransform(1, 0, 0, 1, 0, 0);
            c.clearRect(0, 0, tiles.px, tiles.px);
            c.save();
            c.setTransform(V.dpr, 0, 0, V.dpr, tiles.px / 2 - V.W / 2 * V.dpr, tiles.px / 2 - V.H / 2 * V.dpr);
            V.drawInto(c, {x:wx, y:wy, size:tiles.size, z, dpr:V.dpr}, () => draw(c, V.W / 2, V.H / 2, tiles.size));
            c.restore();
            gl.bindTexture(gl.TEXTURE_2D, atlas);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, u, v, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
            tile.same = same;
        }
        return [u / tiles.atlas, v / tiles.atlas];
    };
    
    /*  How strong the chevrons on the slide on (x, y) are, 0 to 255: faint where it's too gentle
        to slide, and stronger the faster it is (see Slides.js, CHEVRON). */
    const chevronOf = (x, y) => {
        const speed = game.slideSpeed(x, y);
        return Math.round(255 * (speed ? CHEVRON.LEAST + (CHEVRON.MOST - CHEVRON.LEAST) * Math.min(1, (speed - 1) / 5) : CHEVRON.STILL));
    };
    
    // ---- The scene ----
    /*  Colors [r, g, b, a] (0 to 255, a 0 to 1) laid one over another, each [color, alpha], as
        one, [r, g, b, a] (0 to 255). */
    const layered = list => {
        let r = 0, g = 0, b = 0, a = 0;
        for (const [color, alpha] of list) {
            const c = rgbaOf(color), ca = c[3] * alpha, out = ca + a * (1 - ca);
            if (out <= 0) continue;
            r = (c[0] * ca + r * a * (1 - ca)) / out;
            g = (c[1] * ca + g * a * (1 - ca)) / out;
            b = (c[2] * ca + b * a * (1 - ca)) / out;
            a = out;
        }
        return [r, g, b, a * 255];
    };
    
    // The triangles of polygon poly ([[x, y]...], not crossing itself), as its points' places
    // in it, by cutting its ears off
    const earsOf = poly => {
        const left = poly.map((_, i) => i), out = [],
            turn = (a, b, c) => (poly[b][0] - poly[a][0]) * (poly[c][1] - poly[a][1]) - (poly[b][1] - poly[a][1]) * (poly[c][0] - poly[a][0]),
            way = Math.sign(poly.reduce((v, [ax, ay], i) => {
                const [bx, by] = poly[(i + 1) % poly.length];
                return v + ax * by - bx * ay;
            }, 0)) || 1;
        for (let guard = 0; left.length > 3 && guard < 500; guard++) {
            const n = left.length,
                i = left.findIndex((b, j) => {
                    const a = left[(j + n - 1) % n], c = left[(j + 1) % n];
                    return turn(a, b, c) * way > 0 && !left.some(p => p !== a && p !== b && p !== c &&
                        turn(a, b, p) * way > 0 && turn(b, c, p) * way > 0 && turn(c, a, p) * way > 0);
                }),
                at = i < 0 ? 0 : i;
            out.push(left[(at + n - 1) % n], left[at], left[(at + 1) % n]);
            left.splice(at, 1);
        }
        out.push(...left);
        return out;
    };
    
    // Points added up, then put on the graphics card: [bytes, how many]
    class Points {
        constructor(size) {
            this.size = size;
            this.n = 0;
            this.room(256);
        }
        room(n) {
            const was = this.bytes;
            this.bytes = new Uint8Array(n * this.size);
            if (was) this.bytes.set(was);
            this.f = new Float32Array(this.bytes.buffer);
            this.i8 = new Int8Array(this.bytes.buffer);
        }
        next() {
            if ((this.n + 1) * this.size > this.bytes.length) this.room(this.bytes.length / this.size * 2);
            return this.n++ * this.size;
        }
        used() {return this.bytes.subarray(0, this.n * this.size);}
    }
    const cellPoints = new Points(CELL_BYTES),
        solidPoints = new Points(MESH_BYTES),
        clearPoints = new Points(MESH_BYTES),
        dotPoints = new Points(DOT_BYTES),
        linePoints = new Points(LINE_BYTES),
        tokenPoints = new Points(MESH_BYTES);
    
    // How strong the shadows of what the scene has are (see shadowLevels)
    const cellStrengths = new Set(), meshStrengths = new Set();
    
    // Adds triangles to a mesh: pts, [[x, y, z]...], three each, from the scene's middle
    // The light there is where what's being added to the scene is, [red, green, blue], 0 to 1
    // (its map's: see build)
    const DAYLIGHT = [1, 1, 1], SHOWN_LEAST = 0.45;
    let ambient = DAYLIGHT;
    // Puts it at bytes[o] on; out of sight (dim), where the fog's over it too, not as dark
    const layLight = (bytes, o, dim) => {
            for (let i = 0; i < 3; i++) bytes[o + i] = Math.round(255 * (dim ? (1 + ambient[i]) / 2 : ambient[i]));
            bytes[o + 3] = dim ? 255 : 0;
        },
        // Map m's (see GameMap: light, tint, and by the time of day: daylight), as dark, and
        // as far from white, as the darkness preference has it
        lightOf = m => {
            const {light:own = 1, tint = DAYLIGHT, daylight = false} = m ?? {},
                // (A dark map's drawn lighter than it is: what can't be seen for the dark isn't
                // in sight, Maynard, 12-30, see Light.js, and what is should be told apart)
                light = SHOWN_LEAST + (1 - SHOWN_LEAST) * own,
                sky = daylight ? pkg.skyOf(game.turn).light : DAYLIGHT;
            return tint.map((v, i) => 1 - (1 - light * v * sky[i]) * cfg.DARKNESS / 100);
        },
        // How bright that is, 0 to 1
        ambientOf = m => {
            const [r, g, b] = lightOf(m);
            return 0.3 * r + 0.59 * g + 0.11 * b;
        };
    
    const addFaces = (points, pts, {normal:[nx, ny, nz], dim, color, mark, strength = 0, at = null}) => {
        meshStrengths.add(Math.round(strength * 255));
        pts.forEach((p, i) => {
            const o = points.next(), f = o / 4, {bytes:b, f:fs, i8} = points, [u, v] = at?.[i] ?? [-1, -1];
            fs[f] = p[0];
            fs[f + 1] = p[1];
            fs[f + 2] = p[2];
            i8[o + 12] = Math.round(nx * 127);
            i8[o + 13] = Math.round(ny * 127);
            i8[o + 14] = Math.round(nz * 127);
            i8[o + 15] = 0;
            layLight(b, o + 36, dim);
            for (let k = 0; k < 4; k++) {
                b[o + 16 + k] = color[k];
                b[o + 20 + k] = mark[k];
            }
            fs[f + 6] = u;
            fs[f + 7] = v;
            fs[f + 8] = strength;
        });
    };
    
    // Adds a line from a to b ([x, y, z], from the scene's middle); between, the ways out of
    // the two sides it's between, if it's only to show at the edge of what's seen (see LINE_VS)
    const addLine = (a, b, color, dim, between = null) => {
        for (const [end, side] of [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]]) {
            const o = linePoints.next(), f = o / 4, {bytes, f:fs, i8} = linePoints;
            for (let i = 0; i < 3; i++) {
                fs[f + i] = a[i];
                fs[f + 3 + i] = b[i];
            }
            i8[o + 24] = end * 127;
            i8[o + 25] = side * 127;
            i8[o + 26] = dim ? 127 : 0;
            i8[o + 27] = between ? 127 : 0;
            for (let i = 0; i < 4; i++) {
                bytes[o + 28 + i] = color[i];
                i8[o + 32 + i] = between ? Math.round([...between[0], ...between[1]][i] * 127) : 0;
            }
        }
    };
    
    const NO_MARK = [0, 0, 0, 0],
        colorOf = (c, alpha = 1) => {
            const [r, g, b, a] = rgbaOf(c);
            return [r, g, b, a * alpha * 255];
        };
    
    // A color as the shaders have it
    const rgb = c => {
        const [r, g, b, a] = rgbaOf(c);
        return [r / 255, g / 255, b / 255, a];
    };
    
    // The turn a light that waxes and wanes was last in sight, for each out of it (dim), so it
    // stays as bright as it was then (Maynard, 12-23: one asleep saw a font fill, and these
    // glow by turns); null in sight. (A cell's its own in every map of a game's world: see
    // World)
    const wavesSeen = {of:null, turns:new Map()};
    const waveSeen = (f, dim) => {
        const {turns} = wavesSeen, k = game.key(f.x, f.y);
        if (wavesSeen.of !== game.world) {
            wavesSeen.of = game.world;
            turns.clear();
        }
        if (!dim) {
            turns.delete(k);
        } else if (!turns.has(k)) {
            turns.set(k, game.turn);
        }
        return turns.get(k) ?? null;
    };
    
    /*  Fixture f (its kind's, kind), a steady wind or an updraft (see Winds.js), on the cell with
        its middle at (cx, cy) from the scene's middle, (wx, wy) in the world, whose top is z
        up (hole: it's one): what moves is laid each time (see layPuffs); an updraft's marks lie
        where it holds you, faintly there. */
    const addWind = (f, kind, cx, cy, wx, wy, hole, z, dim, mark, out) => {
        const seed = f.x * 1.7 + f.y * 2.9;
        if (kind.blows) {
            const [ax, ay] = NORMALS[(f.facing ?? 0) % 6];
            // (Over a hole, about level with what's round it: its rim's height)
            out.winds.push({x:wx, y:wy, z:hole ? z + cfg.PERSPECTIVE.HOLE_DEPTH : z, ux:ax, uy:ay, seed, dim});
            return;
        }
        const top = Math.min(game.liftTop(f) / STEPS, cutZ()), blows = game.liftBlows(f);
        out.winds.push({x:wx, y:wy, z:top, lift:!blows ? WIND.STILL : game.liftBlows(f, game.turn + 1) ? 1 : WIND.DYING, moves:blows, seed, dim, mark:[...mark]});
        if (blows) out.prisms.push({x:f.x, y:f.y, foot:CORNERS.map(([px, py]) => [cx + px, cy + py]), z0:top - 0.01, z1:top});
    };
    
    // Fixture f (its kind's, kind), standing at (cx, cy) from the scene's middle, z0 up
    const addFixture = (f, kind, cx, cy, z0, dim, mark, out) => {
        const fill = dataColor(kind.fillColor, '--solid'),
            edge = dataColor(kind.borderColor, '--solid-edge'),
            alpha = ['door', 'portcullis', 'sconce', 'ladder', 'lever'].includes(kind.shape) || game.fixtureBlocks(f.x, f.y) ? 1 : kind.harvest && !f.state?.grown ? 0.25 : 0.6,
            points = alpha < 1 ? clearPoints : solidPoints,
            // (How strong its shadow is: a portcullis's bars and frame, each drawn as it is, are
            // solid, however much is seen between them, Maynard, 12-30)
            strength = kind.shape === 'portcullis' ? 1 : clamp((game.fixtureValue(f, 'coverage') ?? 100) / 100, 0, 1);
        let top = null;
        for (const [foot, h, color, from = 0] of footprintsOf(f, kind)) {
            const k = h > 0 ? 1 - kind.taper : 1,
                // (What's flat a little up, so it's not in the ground)
                z1 = z0 + Math.max(h, 0.01),
                look = {dim, color:colorOf(color === 'edge' ? edge : fill, alpha), mark, strength:h > 0 ? strength : 0},
                way = Math.sign(foot.reduce((v, [ax, ay], i) => {
                    const [bx, by] = foot[(i + 1) % foot.length];
                    return v + ax * by - bx * ay;
                }, 0)) || 1,
                low = foot.map(([px, py]) => [cx + px, cy + py, z0 + from]),
                // (The glow of a crack over it)
                high = foot.map(([px, py]) => [cx + px * k, cy + py * k, z1 + (color === 'edge' && !['portcullis', 'sconce', 'ladder', 'lever'].includes(kind.shape) ? 0.01 : 0)]);
            for (let i = 0; h > 0.01 && i < foot.length; i++) {
                const j = (i + 1) % foot.length,
                    dx = foot[j][0] - foot[i][0], dy = foot[j][1] - foot[i][1], l = Math.hypot(dx, dy) || 1;
                addFaces(points, way > 0 ? [high[i], low[i], high[j], high[j], low[i], low[j]] : [high[i], high[j], low[i], high[j], low[j], low[i]],
                    {...look, normal:[dy / l * way, -dx / l * way, 0]});
            }
            const ears = earsOf(high);
            if (way < 0) ears.reverse();
            addFaces(points, ears.map(i => high[i]), {...look, normal:[0, 0, 1]});
            top ??= z1;
            out.prisms.push({x:f.x, y:f.y, foot:low.map(([px, py]) => [px, py]), z0:z0 + from, z1});
        }
        // Its signs' boards, each sticking out the way it points, its top at its height
        for (const s of game.signsOf(f)) {
            const [ux, uy] = pkg.signs.wayOf(s.orientation), t = SIGN.THICK / 2, z1 = z0 + s.height,
                zs = Math.max(z0, z1 - SIGN.HIGH),
                look = {dim, color:colorOf(dataColor(s.color, '--solid')), mark, strength:1},
                // (Round it, the way its faces are seen from outside: as a cell's corners go)
                foot = [[0, -t], [SIGN.LONG, -t], [SIGN.LONG, t], [0, t]].map(([a, b]) => [cx + a * ux - b * uy, cy + a * uy + b * ux]),
                at = (i, z) => [...foot[i % 4], z];
            for (let i = 0; i < 4; i++) {
                const [ax, ay] = foot[i], [bx, by] = foot[(i + 1) % 4], l = Math.hypot(bx - ax, by - ay);
                addFaces(solidPoints, [at(i, z1), at(i, zs), at(i + 1, z1), at(i + 1, z1), at(i, zs), at(i + 1, zs)],
                    {...look, normal:[(by - ay) / l, -(bx - ax) / l, 0]});
            }
            addFaces(solidPoints, [at(0, z1), at(1, z1), at(2, z1), at(0, z1), at(2, z1), at(3, z1)], {...look, normal:[0, 0, 1]});
            out.prisms.push({x:f.x, y:f.y, foot, z0:zs, z1});
        }
        const disc = (r, color, a, z) => {
            const pts = [];
            for (let i = 0; i < 24; i++) {
                const p = j => [cx + r * Math.cos(2 * Math.PI * j / 24), cy + r * Math.sin(2 * Math.PI * j / 24), z];
                pts.push([cx, cy, z], p(i), p(i + 1));
            }
            addFaces(clearPoints, pts, {normal:[0, 0, 1], dim, color:colorOf(color, a), mark});
        };
        // What it holds, a disc on its top, as wide as it's full (its size, seen from above,
        // goes as how much: a full one HELD_SIZE of its top across); and its keyhole, if it's
        // locked
        const holds = kind.holds, held = holds ? game.heldMl(f) : 0;
        if (held > 0) {
            const spill = pkg.items.get(pkg.Parts.main(f.liquid))?.spill;
            disc(kind.size * HEX_APOTHEM * (1 - kind.taper) * HELD_SIZE * Math.sqrt(Math.min(1, held / holds.capacity)),
                spill?.color ?? css('--solid'), Math.max(HELD_MIN_ALPHA, spill?.opacity ?? 1), top + 0.01);
        }
        if (f.state?.locked) disc(0.07, edge, 1, top + 0.02);
        if (kind.portal && f.state?.open) out.turning.push({f, kind, cx, cy, z:top + 0.02, dim});
        const glow = game.glowOf(f);
        if (glow) {
            const [r, g, b] = rgb(dataColor(glow.color, '--solid')), k = glow.strength,
                // (A sconce's from its flame, by its wall)
                [ox, oy] = kind.shape === 'sconce' ? (a => [SCONCE.OUT * Math.cos(a), SCONCE.OUT * Math.sin(a)])(dirAngle(f.facing ?? 0)) : [0, 0];
            out.glows.push({x:cx + ox, y:cy + oy, z:top + GLOW_UP, radius:glow.radius, color:[r * k, g * k, b * k], restless:glow.restless, steady:glow.steady, wave:glow.wave, seen:glow.wave ? waveSeen(f, dim) : null, dim, seed:f.x * 1.7 + f.y * 2.9});
        }
        // (What bubbles: see layBoils)
        if (kind.bubbles && !dim && BUBBLES.on) {
            out.boils.push({k:pkg.cellKey(f.x, f.y), map:game.mapAt(f.x, f.y) ?? game.gameMap, color:glow ? dataColor(glow.color, '--solid') : fill, foot:footprintsOf(f, kind)[0][0], cx, cy, z:top + 0.01});
        }
        if (f.hp != null) out.bars.push({x:cx, y:cy, z:z0, hp:f.hp, of:kind.hp ?? f.hp});
    };
    
    // Ramp or bridge f's deck: across its cell, from its low end (at its facing) to its high,
    // with its kind's deckLines lines across it; its cell's middle moved (ox, oy) to where
    // it's drawn, from the scene's middle; tile, where what's on it is in the atlas
    const addDeck = (f, ox, oy, dim, mark, tile, out) => {
        const kind = game.fixtureType(f),
            fill = colorOf(dataColor(kind.fillColor, '--solid')),
            edge = colorOf(dataColor(kind.borderColor, '--solid-edge')),
            e = f.facing ?? 0,
            [wx, wy] = pkg.hex.center(f.x, f.y),
            pts = [[e, f.low], [e + 1, f.low], [e + 3, f.high], [e + 4, f.high]].map(([c, z]) =>
                [wx + ox + CORNERS[c % 6][0], wy + oy + CORNERS[c % 6][1], z / STEPS]),
            quad = ([a, b, c, d]) => [a, b, c, a, c, d],
            way = Math.sign((pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0])) || 1,
            faced = q => way > 0 ? q : [...q].reverse(),
            at = tile[0] < 0 ? null : quad(faced(pts)).map(([px, py]) => [px - wx - ox, py - wy - oy]
                .map((v, i) => tile[i] + (v / TILE_SPAN + 0.5) * tiles.px / tiles.atlas)),
            down = p => [p[0], p[1], p[2] - DECK_THICK];
        addFaces(solidPoints, quad(faced(pts)), {normal:[0, 0, 1], dim, color:fill, mark, strength:1});
        // (What's on it, over its planks)
        if (at) addFaces(clearPoints, quad(faced(pts)).map(([px, py, pz]) => [px, py, pz + 0.02]), {normal:[0, 0, 1], dim, color:NO_MARK, mark:NO_MARK, at});
        for (let i = 0; i < 4; i++) {
            const a = pts[i], b = pts[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
            addFaces(solidPoints, way > 0 ? [a, down(a), b, b, down(a), down(b)] : [a, b, down(a), b, down(b), down(a)],
                {normal:[dy / l * way, -dx / l * way, 0], dim, color:fill, mark, strength:1});
        }
        // Its planks and its edge
        const line = (a, b, wide) => {
                const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * wide / 2, ny = dx / l * wide / 2,
                    q = [[a[0] - nx, a[1] - ny, a[2] + 0.01], [b[0] - nx, b[1] - ny, b[2] + 0.01],
                        [b[0] + nx, b[1] + ny, b[2] + 0.01], [a[0] + nx, a[1] + ny, a[2] + 0.01]];
                addFaces(solidPoints, quad(q), {normal:[0, 0, 1], dim, color:edge, mark});
            },
            between = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
        for (let i = 1; i < kind.deckLines; i++) line(between(pts[0], pts[3], i / kind.deckLines), between(pts[1], pts[2], i / kind.deckLines), 0.015);
        for (let i = 0; i < 4; i++) line(pts[i], pts[(i + 1) % 4], 0.03);
        out.prisms.push({x:f.x, y:f.y, foot:pts.map(([px, py]) => [px, py]), z0:Math.min(f.low, f.high) / STEPS, z1:(f.low + f.high) / 2 / STEPS});
        if (f.hp != null) out.bars.push({x:wx + ox, y:wy + oy, z:(f.low + f.high) / 2 / STEPS, hp:f.hp, of:kind.hp ?? f.hp});
    };
    
    /*  What stands up of what lies on a cell's ground (stands: see RenderCells.planGround),
        its cell's middle at (cx, cy) from the scene's, zAt(px, py) how high it stands
        there (from the cell's middle): coins as one cylinder, its side darker, debris as
        pyramids, in its material's color, as solid as its opacity says, both outlined thin
        and darker (so what's nearly clear still shows). (Their shadows are on the cell's
        tile, longer than others, so how high they are shows at a glance.) */
    const addStands = (stands, cx, cy, zAt, dim, mark) => {
        for (const {coins, color, pyramids} of stands) {
            if (coins) {
                const {h, foot} = coins, n = foot.length,
                    ink = colorOf(css('--coin-ink')),
                    low = foot.map(([px, py]) => [cx + px, cy + py, zAt(px, py)]),
                    high = low.map(([px, py, pz]) => [px, py, pz + h]),
                    [mx, my] = foot.reduce(([ax, ay], [px, py]) => [ax + px / n, ay + py / n], [0, 0]),
                    // (The way out of side i)
                    out = foot.map(([ax, ay], i) => {
                        const [bx, by] = foot[(i + 1) % n], ox = (ax + bx) / 2 - mx, oy = (ay + by) / 2 - my, l = Math.hypot(ox, oy) || 1;
                        return [ox / l, oy / l];
                    });
                for (let i = 0; i < n; i++) {
                    const j = (i + 1) % n;
                    addFaces(solidPoints, [high[i], low[i], high[j], high[j], low[i], low[j]],
                        {normal:[...out[i], 0], dim, color:colorOf(K.toward(color, -0.35)), mark});
                    addFaces(solidPoints, [[cx + mx, cy + my, zAt(mx, my) + h], high[i], high[j]], {normal:[0, 0, 1], dim, color:colorOf(color), mark});
                    addLine(high[i], high[j], ink, dim);
                    addLine(low[i], low[j], ink, dim);
                    addLine(low[i], high[i], ink, dim, [out[(i + n - 1) % n], out[i]]);
                }
            }
            for (const p of pyramids ?? []) {
                const low = p.foot.map(([px, py]) => [cx + px, cy + py, zAt(px, py)]),
                    tip = [cx + p.x, cy + p.y, zAt(p.x, p.y) + p.h],
                    ink = colorOf(K.toward(p.color, -0.6));
                low.forEach((a, i) => {
                    const b = low[(i + 1) % 3], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
                    addFaces(p.opacity < 1 ? clearPoints : solidPoints, [a, b, tip],
                        {normal:[dy / l, -dx / l, 0], dim, color:colorOf(p.color, p.opacity), mark});
                    addLine(a, b, ink, dim);
                    addLine(a, tip, ink, dim);
                });
            }
        }
    };
    
    // The world the view sees, at the focus, and a little more: what's below the focus is
    // drawn in toward the middle, from off the screen, by up to a hole's depth, with the most
    // relief either way, or how far down the lowest of what was drawn last is, over twice the
    // camera's height (see View.scaleAt): [x0, y0, x1, y1]
    const viewRect = () => {
        const [x0, y0] = screenToWorld(0, 0, focusZ()), [x1, y1] = screenToWorld(V.W, V.H, focusZ()),
            deep = Math.min(DEEPEST, Number.isFinite(scene.zLow) ? focusZ() - scene.zLow : 0),
            m = Math.max(PERSPECTIVE.HOLE_DEPTH + 4, deep) / (2 * PERSPECTIVE.CAMERA) + 1;
        return [x0 - m, y0 - m, x1 + m, y1 + m];
    };
    
    /*  What the scene covers: the view and some way past it (see MARGIN), the same (===)
        while the view stays in it, and isn't far smaller. [x0, y0, x1, y1], world. (What's
        seen through bridges is worked out over it too: see Render.windowsNow.) */
    let kept = null;
    const region = () => {
        const view = viewRect(), w = view[2] - view[0], h = view[3] - view[1];
        if (!kept || view[0] < kept[0] || view[1] < kept[1] || view[2] > kept[2] || view[3] > kept[3] ||
            kept[2] - kept[0] > 2 * (w * (1 + 2 * MARGIN_SHARE) + 2 * MARGIN)) {
            const mw = MARGIN + MARGIN_SHARE * w, mh = MARGIN + MARGIN_SHARE * h;
            kept = [view[0] - mw, view[1] - mh, view[2] + mw, view[3] + mh];
        }
        return kept;
    };
    
    /*  A tile (see tileFor) laid level, its middle at (cx, cy) from the scene's, z up: all
        of it, so what reaches past its cell shows there too. */
    const layTile = (tile, cx, cy, z, dim, mark) => {
        if (tile[0] < 0) return;
        const r = TILE_SPAN / 2, sq = [[-r, -r], [r, -r], [r, r], [-r, -r], [r, r], [-r, r]];
        addFaces(clearPoints, sq.map(([px, py]) => [cx + px, cy + py, z]), {
            normal:[0, 0, 1], dim, color:NO_MARK, mark,
            at:sq.map(([px, py]) => [tile[0] + (px / TILE_SPAN + 0.5) * tiles.px / tiles.atlas, tile[1] + (py / TILE_SPAN + 0.5) * tiles.px / tiles.atlas])
        });
    };
    
    /*  Draws what's flat on cell key's top (at (x, y)) on its tile (see tileFor): what's
        spilled on it, a heal or harm tile, a teleporter (at time now). */
    const drawFlat = ({key, x, y, spill, flat, port}, now, sx, sy, s) => {
        if (spill) K.drawSpill(spill, key, x, y, sx, sy, s);
        if (flat) K.drawTile(flat);
        if (port) K.drawTeleporter(port, now);
    };
    
    // What lies flat on cell (x, y)'s ground (lying), z up, drawn on tile key (see tileFor;
    // seen px a hex on the board, so zoomed out it's the diamond for a heap), unless it's
    // there as it is already: there's a lot of it, some way into a map. Returns [where the
    // tile is, what stands up of it, for addStands].
    const tileOfLying = (key, lying, x, y, z, seen) => {
        let stands = null;
        const at = tileFor(key, x, y, z, K.groundSign(lying, seen), () => {
                const plan = K.planGround(lying, seen);
                K.drawGround(lying, plan);
                ({stands} = plan);
            }),
            tile = tiles.at.get(key);
        if (stands) tile.stands = stands;
        return [at, tile?.stands ?? []];
    };
    
    // (Where what's on a cell that's only there for its shadow puts what isn't drawn)
    const UNSEEN = {prisms:[], bars:[], flows:[], boils:[], turning:[], glows:[], warm:[], winds:[]};
    
    // An item's light (glow: see items.json5), its own cell's middle at (x, y, z), from the
    // scene's, where it's so light anyway (light: see ambientOf): by day, it hardly shows.
    // Steady (a lantern's flame), so the board isn't drawn over and over for it, but one
    // that's burning low, which flickers (see Lamps.js)
    const glowAt = ({color, radius, strength, flickers = false}, light, x, y, z, dim = false) => ({
        x, y, z, radius, color:rgb(dataColor(color, '--solid')).slice(0, 3).map(v => v * strength * Math.min(1, 0.2 + 2.5 * (1 - light))), restless:false, flickers, steady:!flickers, dim, seed:0
    });
    
    /*  Lays the light the lava in the scene gives off (Maynard, 12-22; or any fluid with a
        glow: see items.json5) on a small picture, a pixel a cell, for the shaders (see
        RenderShaders.js, warmthAt), however much of it there is: warm, its cells ([{x, y, z,
        share (how much of it it covers), glow}]). Each lights those within its radius, less
        further off, more of it more, up to its strength (so a lake's shore isn't many times
        a pool's). From about (mx, my), world. Returns where the picture is: [x, y (its first
        pixel, from there), how many across, down], 0 across without any. */
    const layWarmth = (warm, mx, my) => {
        if (!warm.length) return [0, 0, 0, 0];
        const past = Math.ceil(Math.max(...warm.map(q => q.glow.radius))) + 2,
            [x0, x1, y0, y1] = ['x', 'y'].flatMap(k => [Math.min(...warm.map(q => q[k])) - past, Math.max(...warm.map(q => q[k])) + past]),
            w = x1 - x0 + 1, h = y1 - y0 + 1, it = new Float32Array(4 * w * h), sums = new Float32Array(2 * w * h),
            // (How much each cell round one gets, by its kind)
            rounds = new Map(), {gl} = S.it;
        for (const {x, y, z, share, glow} of warm) {
            let round = rounds.get(glow);
            if (!round) {
                const n = Math.ceil(glow.radius) + 1;
                rounds.set(glow, round = {
                    color:rgb(dataColor(glow.color, '--solid')).map(v => v * glow.strength),
                    cells:pkg.hex.disk(0, 0, n).map(c => {
                        const far = Math.min(1, Math.hypot(...pkg.hex.center(c.x, c.y)) / glow.radius);
                        return [c.x, c.y, (1 - far * far) ** 2];
                    })
                });
            }
            for (const [dx, dy, near] of round.cells) {
                const i = (y + dy - y0) * w + x + dx - x0, much = near * share,
                    // (How high it is counts just past where it reaches too: it's read between
                    // pixels)
                    counts = much + 1e-4;
                for (let c = 0; c < 3; c++) it[4 * i + c] += much * round.color[c];
                it[4 * i + 3] += counts * z;
                sums[2 * i] += much;
                sums[2 * i + 1] += counts;
            }
        }
        for (let i = 0; i < w * h; i++) {
            const much = sums[2 * i], k = much ? (1 - Math.exp(-WARM_MUCH * much)) / much : 0;
            for (let c = 0; c < 3; c++) it[4 * i + c] *= k;
            if (sums[2 * i + 1]) it[4 * i + 3] /= sums[2 * i + 1];
        }
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, partsOf().warm);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, it);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        for (const [name, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) {
            gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + name], gl[v]);
        }
        const [ox, oy] = pkg.hex.center(x0, y0);
        return [ox - mx, oy - my, w, h];
    };
    
    /*  Makes the scene: those of cells ([{x, y}]) you know of, each where it's seen (through a
        bridge, where that is: portal, see Render.windowsNow), with what's on it and its marks
        (View.marks, which it takes); and casters ([{x, y}]), unseen, for the shadows they
        and what stands on them cast on the rest. From about (mx, my), world. key: what it's
        made from. again: made again at once, with its tiles the size it turned out to need
        (see tileSize). */
    const build = ({key, portal, cells, casters = [], mx, my}, again = false) => {
        scene.builds = (scene.builds ?? 0) + 1;
        sizeTiles();
        tiles.wants = 0;
        K.newSpills();
        const sight = game.cellsInSight(),
            seen = game.gameMap.seenCells,
            fogOn = !!sight,
            out = {prisms:[], bars:[], flows:[], boils:[], turning:[], glows:[], warm:[], winds:[]},
            grid = cam.size >= GRID_MIN_SIZE,
            stepper = game.getPlayerCore() ?? null,
            stepHeight = game.stepHeightOf(stepper),
            {teleporters, currents} = game.world,
            marks = V.marks ?? new Map(),
            taken = new Set(),
            // What each map drawn has that its cells share
            maps = new Map(),
            shared = map => {
                let v = maps.get(map);
                if (!v) {
                    const plain = game.baseSurface(map), {visitedQuads:visited, quads} = map.tileGenerator, [fx, fy] = map.origin;
                    maps.set(map, v = {
                        light:ambientOf(map), lit:lightOf(map), plain, floor:dataColor(plain?.fillColor, '--bg'),
                        tinted:(x, y) => !!visited?.size && visited.has(K.quadKey(quads, x - fx, y - fy))
                    });
                }
                return v;
            },
            mapOf = (x, y) => game.mapAt(x, y) ?? game.gameMap,
            // The cell seen where (x, y) is
            sourceOf = (x, y) => portal.size ? portal.get(pkg.cellKey(x, y)) ?? null : null,
            // (How high the cell seen at (x, y) is, or the liquid that covers it)
            surfaces = new Map(),
            surfaceZ = (x, y) => {
                const k = pkg.cellKey(x, y);
                let v = surfaces.get(k);
                if (v === undefined) {
                    v = heightOf(x, y);
                    const t = game.seenTerrainAt(x, y);
                    if (t?.mix && mapOf(x, y).classOf(t) === 'ground') {
                        const spill = K.spillOf(t);
                        if (spill?.cover >= 1) v += spill.depth;
                    }
                    surfaces.set(k, v);
                }
                return v;
            },
            line = [0, 0, 0, 0, 0, 0],
            clouds = new Map(),
            // (Now: a tile's drawn with its own camera)
            {size} = cam;
        cellPoints.n = solidPoints.n = clearPoints.n = linePoints.n = 0;
        cellStrengths.clear();
        meshStrengths.clear();
        let zLow = Infinity, zHigh = -Infinity, before = null;
        const shownNow = () => ({cells:cellPoints.n, solids:solidPoints.n, clears:clearPoints.n}),
            all = casters.length ? [...cells, ...casters] : cells;
        for (let i = 0; i < all.length; i++) {
            const {x:dx0, y:dy0} = all[i], unseen = i >= cells.length;
            // (How much there is before the unseen)
            if (unseen) before ??= shownNow();
            const over = sourceOf(dx0, dy0),
                x = over ? over[0] : dx0, y = over ? over[1] : dy0,
                k = pkg.cellKey(x, y);
            if (fogOn && !seen.has(k)) continue;
            const map = mapOf(x, y),
                {light, lit, plain, floor, tinted:visited} = shared(map),
                t = game.seenTerrainAt(x, y),
                kind = t ? map.classOf(t) : 'ground',
                wall = kind === 'wall',
                hole = kind === 'hole',
                solid = wall ? game.solidOf(t) : null,
                column = kind === 'ground' ? game.columnOf(t) : null,
                surface = wall ? null : game.surfaceOf(t),
                spill = !wall && !hole ? K.spillOf(t) : null,
                // (Covering the cell: the cell's color, its edges lit, with no tile)
                full = spill?.cover >= 1,
                shows = spill ? spill.under : surface,
                own = wall ? dataColor(solid?.fillColor, '--solid') : hole ? dataColor(surface?.fillColor, '--hole') :
                    column ? dataColor(column.fillColor, '--solid') : t && shows !== plain ? dataColor(shows?.fillColor, '--bg') : null,
                alpha = wall ? solidFillAlpha(solid) : 1,
                lies = column && shows !== plain ? dataColor(shows?.fillColor, '--bg') : null,
                under = !own || alpha < 1 || rgbaOf(own)[3] < 1,
                tinted = under && visited(x, y),
                m = kind === 'ground' && t?.top ? t.top / STEPS + V.glideZ(x, y) : 0,
                tint = m && Math.sign(m) * Math.min(K.RELIEF_TINT_MAX, K.RELIEF_TINT * Math.abs(m)),
                dim = !!sight && !sight.has(k),
                fixture = game.seenFixtureOn(x, y, k),
                port = teleporters.get(k),
                lying = game.seenGroundAt(x, y, k),
                z = heightOf(x, y),
                zTop = full ? z + spill.depth : z,
                [wx, wy] = pkg.hex.center(dx0, dy0),
                cx = wx - mx, cy = wy - my,
                rowOfBridge = wall && solid?.id === pkg.bridges.BRIDGE_SOLID,
                side = rgbaOf(K.topColor(under ? floor : '', tinted, own, alpha, lies, 0)),
                bare = K.topColor(under ? floor : '', tinted, own, alpha, lies, tint),
                top = full ? layered([[bare, 1], [spill.color, 1]]) : rgbaOf(bare);
            // (What gives off light isn't dark itself; and what lies there that does)
            const hot = spill && pkg.items.get(spill.main)?.glow;
            ambient = hot ? lit.map(v => Math.max(v, spill.cover)) : lit;
            if (hot) out.warm.push({x:dx0, y:dy0, z:zTop, share:spill.cover, glow:hot});
            if (!unseen) for (const it of lying?.inventory.items ?? []) {
                const glow = game.itemGlow(it);
                if (glow) out.glows.push(glowAt(glow, light, cx, cy, zTop + GLOW_LYING, dim));
            }
            // (What's in the air over it: see layPuffs; out of sight for that alone too: it's
            // what's seen there)
            const gases = unseen ? null : game.gasAt(x, y);
            if (gases && (!dim || game.isClouded(x, y))) {
                // (Over a chasm, about level with what's round it)
                const over = hole ? Math.max(zTop, ...pkg.hex.dirs.map(([ex, ey]) => surfaceZ(dx0 + ex, dy0 + ey))) - 0.5 : zTop;
                // (A fire's light: as the lava's, see layWarmth, but a cell of it far brighter
                // than one of lava, which is lit by a lake of it: one fire alone gave hardly
                // any, Maynard, 12-30; and a low fire, a fire pit's, not much less than a high)
                for (const [id, n] of Object.entries(gases)) {
                    const {flame} = pkg.gases.get(id) ?? {};
                    if (flame && n >= FLAME.LEAST) {
                        out.warm.push({x:dx0, y:dy0, z:over + 0.4, share:FLAME.LIGHT * Math.sqrt(Math.min(1, n / 100)), glow:flame});
                    }
                }
                clouds.set(pkg.cellKey(dx0, dy0), {x:wx, y:wy, z:over, light, seed:x * 1.7 + y * 2.9, ...cloudOf(gases)});
            }
            // Its marks: its highlights
            const list = [];
            // (A color that isn't there, '', is no mark: it'd be black)
            for (const [color, a] of marks.get(k) ?? []) if (color) list.push([color, a]);
            if (marks.has(k)) taken.add(k);
            const mark = list.length ? layered(list) : NO_MARK;
            // Its sides, outline and ledges
            let edges = 0, ledges = 0, runsOn = 0;
            if (full) {
                K.fullSpillEdges(spill, x, y).forEach((way, e) => {
                    if (way > 0) edges |= 1 << e;
                    if (way < 0) ledges |= 1 << e;
                    if (way === null) runsOn |= 1 << e;
                });
            }
            for (let e = 0; e < 6; e++) {
                const [ex, ey] = pkg.hex.dirs[e], next = sourceOf(dx0 + ex, dy0 + ey),
                    nx = next ? next[0] : dx0 + ex, ny = next ? next[1] : dy0 + ey,
                    zn = surfaceZ(nx, ny);
                line[e] = zn;
                if (wall) {
                    if (!K.sameTerrain(t, nx, ny) || Math.abs(heightOf(nx, ny) - z) >= 0.01) edges |= 1 << e;
                } else if (!full && !hole && !next === !over && zTop === z && z - zn > stepHeight && (!fogOn || seen.has(pkg.cellKey(nx, ny))) &&
                    K.kindOf(game.seenTerrainAt(nx, ny)) === 'ground' &&
                    game.isClimb(game.climbRiseOf(x, y, nx, ny, stepper ? game.heightOf(stepper) : undefined), stepper)) {
                    ledges |= 1 << e;
                }
            }
            // What's drawn on a tile: what's spilled on it, a heal or harm tile, a teleporter
            // (then, on one over that, what lies on it)
            const shown = fixture?.revealedAt != null,
                type = shown ? game.fixtureType(fixture) : null,
                feature = shown && fixture.type === FIXTURE_FEATURE,
                ramp = shown && type.ramp,
                flat = shown && !feature;
            let tile = [-1, -1];
            if (lying && !ramp && !unseen) {
                const [at, standing] = tileOfLying('lies' + k, lying, x, y, z, size);
                layTile(at, cx, cy, zTop + 0.01, dim, mark);
                addStands(standing, cx, cy, () => zTop, dim, mark);
            }
            // (A wind that carries you off is drawn with the winds: see layPuffs)
            const drawn = port?.look ? null : port;
            if (port?.look && !unseen) out.winds.push({x:wx, y:wy, z:zTop, shaft:port.look === 'wind_up' ? 1 : -1, on:port.on, seed:x * 1.7 + y * 2.9, dim});
            if (!unseen && (spill && !full || flat || drawn)) {
                const on = {key:k, x, y, spill:full ? null : spill, flat:flat ? fixture : null, port:drawn};
                tile = tileFor(k, x, y, z, flat || drawn ? null :
                    [t, ...pkg.hex.dirs.map(([ex, ey]) => game.seenTerrainAt(x + ex, y + ey)), ...K.piecesOf(spill, x, y) ?? []],
                    (c, sx, sy, s) => drawFlat(on, performance.now(), sx, sy, s));
                if (drawn?.on) out.turning.push({port, key:k, x, y, z, on});
            }
            // (Its cell, on the graphics card's terms)
            const o = cellPoints.next(), f = o / 4, {bytes:b, f:fs} = cellPoints,
                outline = wall ? rgbaOf(dataColor(solid?.borderColor, '--solid-edge')) : null,
                stands = wall ? solid : column,
                casts = rowOfBridge ? 0 : clamp((stands?.coverage ?? 100) / 100, 0, 1);
            fs[f] = cx;
            fs[f + 1] = cy;
            fs[f + 2] = zTop;
            fs[f + 3] = wall && !rowOfBridge && !game.inMountain(t) ? 1 : 0;
            for (let e = 0; e < 6; e++) fs[f + 4 + e] = line[e];
            for (let i = 0; i < 3; i++) {
                b[o + 40 + i] = side[i];
                b[o + 44 + i] = top[i];
                b[o + 48 + i] = outline ? outline[i] : 0;
            }
            b[o + 43] = 0;
            layLight(b, o + 68, dim);
            b[o + 47] = wall || hot && full ? 0 : 255; // (no shadows on what gives off light)
            b[o + 51] = outline ? outline[3] * 255 : 0;
            b[o + 52] = edges;
            b[o + 53] = ledges;
            b[o + 54] = (grid && !dim && !wall && !hole ? 1 : 0) | (full ? 2 : 0) | runsOn << 2;
            b[o + 55] = Math.round(casts * 255);
            cellStrengths.add(b[o + 55]);
            // (A slide's chevrons: the way it goes, and how strong they are: see Slides.js)
            // or an elevator's rings (see Elevators.js, RINGS)
            const lifts = kind === 'ground' && !unseen && !ramp && !!(t?.elevator || t?.plate);
            b[o + 72] = lifts ? t.elevator ? RINGS.AS : RINGS.PLATE : kind === 'ground' && !unseen && t?.slide && !ramp ? t.slide : 0;
            b[o + 73] = lifts ? 255 * RINGS.STRONG : b[o + 72] ? chevronOf(x, y) : 0;
            fs[f + 14] = tile[0];
            fs[f + 15] = tile[1];
            // (A deck's, and an updraft's, where they hold you: see addDeck, addWind)
            for (let i = 0; i < 4; i++) b[o + 64 + i] = ramp || shown && type.lifts ? 0 : mark[i];
            zLow = Math.min(zLow, zTop, ...line);
            zHigh = Math.max(zHigh, zTop);
            if (!unseen && wall && t.hp < (solid?.hp ?? t.hp)) out.bars.push({x:cx, y:cy, z, hp:t.hp, of:solid.hp});
            if (!unseen && spill && !dim && BUBBLES.on) {
                const current = currents.get(k);
                if (current && (full || tile[0] >= 0)) {
                    out.flows.push({k, map, spill, current, cx, cy, z:zTop, tile:full ? null : tile});
                }
            }
            if (ramp) {
                // (What lies on a deck, on it)
                const [sx, sy] = pkg.hex.center(x, y),
                    [on, standing] = lying && !unseen ? tileOfLying('deck' + k, lying, x, y, V.standZ(x, y), size) : [[-1, -1], []],
                    // (How high the deck is there: from its low end, at its facing, to its high)
                    [ax, ay] = NORMALS[(fixture.facing ?? 0) % 6],
                    middle = (fixture.low + fixture.high) / 2 / STEPS,
                    slope = (fixture.low - fixture.high) / STEPS / (2 * HEX_APOTHEM);
                addDeck(fixture, cx - sx, cy - sy, dim, mark, on, unseen ? UNSEEN : out);
                addStands(standing, cx, cy, (px, py) => middle + (px * ax + py * ay) * slope + 0.02, dim, mark);
                zHigh = Math.max(zHigh, fixture.high / STEPS);
            } else if (feature && (type.blows || type.lifts)) {
                addWind(fixture, type, cx, cy, wx, wy, hole, z, dim, mark, unseen ? UNSEEN : out);
            } else if (feature) {
                addFixture(fixture, type, cx, cy, z, dim, mark, unseen ? UNSEEN : out);
                zHigh = Math.max(zHigh, z + Math.max(0, game.fixtureHeight(fixture) || 0));
            }
        }
        ambient = DAYLIGHT;
        for (const list of Object.values(UNSEEN)) list.length = 0;
        // (The rings on open altars: each a tile on its top)
        for (const q of out.turning) if (q.f) addRings(q);
        // (Without room for its tiles, or with room now for bigger ones: made again, those not
        // in it gone; liquids went undrawn zoomed in, Maynard, 12-21)
        tiles.wanted = tiles.wants;
        if (!again && (tiles.over || tileSize().px !== tiles.px)) {
            tiles.over = false;
            for (const [k, tile] of tiles.at) {
                if (tile.used === scene.builds) continue;
                tiles.free.push(tile.slot);
                tiles.at.delete(k);
            }
            build({key, portal, cells, casters, mx, my}, true);
            return;
        }
        for (const k of taken) marks.delete(k);
        if (S.it) {
            const {gl} = S.it, {cellBuffer, meshBuffer, lineBuffer} = partsOf(),
                solidBytes = solidPoints.used(), clearBytes = clearPoints.used();
            gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, linePoints.used(), gl.DYNAMIC_DRAW);
            gl.bindBuffer(gl.ARRAY_BUFFER, cellBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, cellPoints.used(), gl.DYNAMIC_DRAW);
            gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, solidBytes.length + clearBytes.length, gl.DYNAMIC_DRAW);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, solidBytes);
            gl.bufferSubData(gl.ARRAY_BUFFER, solidBytes.length, clearBytes);
            out.warmAt = layWarmth(out.warm, mx, my);
        }
        // (The clouds: from what the last turn made of them to what this one does)
        const {world, turn} = game;
        if (scene.world !== world || scene.turn !== turn) {
            // (On from the turn before: not a jump, as in glowsNow)
            const on = scene.world === world && scene.turn === turn - 1;
            Object.assign(scene, {world, turn, turnAt:performance.now(), cloudsWere:on ? scene.clouds : null});
        }
        Object.assign(scene, out, {
            clouds, key, x:mx, y:my, shown:before ?? shownNow(), cells:cellPoints.n, solids:solidPoints.n, clears:clearPoints.n, lines:linePoints.n, portal, taken,
            levels:shadowLevels(cellStrengths, meshStrengths),
            zLow:Number.isFinite(zLow) ? zLow : 0, zHigh:Number.isFinite(zHigh) ? zHigh : 1, tilePx:tiles.px, stale:false
        });
    };
    
    const ringsTile = ({f, kind}) => tileFor('rings' + pkg.cellKey(f.x, f.y), f.x, f.y, cellZ(f.x, f.y), null,
            (c, sx, sy, s) => K.drawPortal([sx, sy], s, kind.size)),
        addRings = q => layTile(ringsTile(q), q.cx, q.cy, q.z, q.dim, NO_MARK);
    
    /*  The pieces' tokens (see Render.standing), as meshes, for the shadows they cast: they're
        drawn over it all themselves, wherever they are, on the canvas (see Render.js), so
        they're only in the light's picture (Maynard, 12-22). */
    const TOKEN_SIDES = 12, TOKEN_LOOK = {dim:false, color:NO_MARK, mark:NO_MARK, strength:1},
        layTokens = tokens => {
            tokenPoints.n = 0;
            for (const {x, y, z, h, r} of tokens) {
                const round = Array.from({length:TOKEN_SIDES}, (_, i) => {
                    const a = 2 * Math.PI * i / TOKEN_SIDES;
                    return [x - scene.x + r * Math.cos(a), y - scene.y + r * Math.sin(a)];
                });
                round.forEach(([ax, ay], i) => {
                    const [bx, by] = round[(i + 1) % TOKEN_SIDES];
                    addFaces(tokenPoints, [[ax, ay, z + h], [ax, ay, z], [bx, by, z + h], [bx, by, z + h], [ax, ay, z], [bx, by, z],
                        [x - scene.x, y - scene.y, z + h], [ax, ay, z + h], [bx, by, z + h]], {...TOKEN_LOOK, normal:[0, 0, 1]});
                });
            }
        };
    
    // A number from 0 to 1, always the same for a, b and c (whole numbers): a bubble's
    const chanceOf = (a, b, c) => {
        let n = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x632BE5AB, 0xC2B2AE35) ^ Math.imul(c, 0x27D4EB2F);
        n = Math.imul(n ^ (n >>> 15), 0x2C1B3C6D);
        n = Math.imul(n ^ (n >>> 12), 0x297A2D39);
        return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
    };
    
    /*  Bubbles drifting on running water, at time now (ms), as points, the way what runs
        through its cell goes (current: [x, y], mm a turn: see World.currents), as fast as the
        current runs, as many cells a second as it does a turn (see Swimming.currentSpeed:
        what a current can push at most). Each grows and fades in, drifts, then shrinks and
        fades out, its drift somewhere about the cell's middle, somewhere else each time
        round. Where it is and how big is all of the time and the cell, so nothing's kept.
        Pale in the liquid's color, and only where the liquid is (see DOT_FS). */
    const layBubbles = now => {
        dotPoints.n = 0;
        if (BUBBLE.SIZE * cam.size < 1) return;
        for (const {k, map, spill, current:[vx, vy], cx, cy, z, tile} of scene.flows ?? []) {
            const flux = Math.hypot(vx, vy);
            if (flux < BUBBLE.LEAST || z > cutZ()) continue;
            const speed = game.currentSpeed(flux, spill.depth * 1000, map);
            if (speed < BUBBLE.SLOWEST) continue;
            const lit = pkg.items.get(spill.main)?.glow ? DAYLIGHT : lightOf(map),
                [r, g, b] = rgbaOf(spill.color).slice(0, 3).map((n, i) => (255 + (n - 255) * BUBBLE.TINT) * lit[i]),
                cell = pkg.hashString(String(k)) >>> 0;
            for (let i = 0, n = flux >= BUBBLE.MORE_MM ? BUBBLE.MORE : BUBBLE.COUNT; i < n; i++) {
                const life = Math.min(BUBBLE.LIFE, BUBBLE.DRIFT / speed) * (0.75 + 0.5 * chanceOf(cell, i, 1)),
                    p = now / 1000 / life + chanceOf(cell, i, 2), round = Math.floor(p), phase = p - round,
                    a = 2 * Math.PI * chanceOf(cell, i, 3 + 2 * round),
                    d = BUBBLE.SPREAD * Math.sqrt(chanceOf(cell, i, 4 + 2 * round)),
                    along = speed * life * (phase - 0.5), swell = Math.sin(Math.PI * phase),
                    bx = d * Math.cos(a) + vx / flux * along, by = d * Math.sin(a) + vy / flux * along,
                    o = dotPoints.next(), f = o / 4, {bytes, f:fs} = dotPoints;
                fs[f] = cx + bx;
                fs[f + 1] = cy + by;
                fs[f + 5] = tile ? tile[0] + (bx / TILE_SPAN + 0.5) * scene.tilePx / tiles.atlas : -1;
                fs[f + 6] = tile ? tile[1] + (by / TILE_SPAN + 0.5) * scene.tilePx / tiles.atlas : -1;
                fs[f + 2] = z + 0.01;
                fs[f + 3] = BUBBLE.SIZE * swell;
                bytes[o + 16] = r;
                bytes[o + 17] = g;
                bytes[o + 18] = b;
                bytes[o + 19] = 255 * BUBBLE.ALPHA * swell;
                turning.bubbles = true;
            }
        }
    };
    
    /*  Bubbles on what bubbles (see BOIL), at time now (ms), as points, after those on running
        water: each swells where it is, fast and then slower, stands, and pops, a ring going out
        from it; then another comes up somewhere else on it. All of it by the time and the cell,
        so nothing's kept. Returns how many. */
    const layBoils = now => {
        const from = dotPoints.n;
        if (BOIL.SIZE * cam.size < 2) return 0;
        for (const {k, map, color, foot, cx, cy, z} of scene.boils ?? []) {
            if (z > cutZ()) continue;
            const lit = lightOf(map), cell = pkg.hashString(String(k)) >>> 0,
                rgb255 = rgbaOf(color).slice(0, 3).map((n, i) => (255 + (n - 255) * BOIL.TINT) * Math.max(BOIL.LIT, lit[i]));
            turning.bubbles = true;
            for (let i = 0; i < BOIL.COUNT; i++) {
                const p = now / 1000 / (BOIL.LIFE * (0.75 + 0.5 * chanceOf(cell, i, 1))) + chanceOf(cell, i, 2), round = Math.floor(p), phase = p - round,
                    pop = (phase - BOIL.SWELLS) / BOIL.POPS;
                if (pop >= 1) continue;
                const big = BOIL.SIZE * (1 - BOIL.LESS * chanceOf(cell, i, 3 + 3 * round)),
                    size = big * (pop > 0 ? 1 + (BOIL.WIDER - 1) * pop : Math.sqrt(Math.min(1, phase / BOIL.SWELLS))),
                    [fx, fy] = foot[Math.floor(foot.length * chanceOf(cell, i, 4 + 3 * round))],
                    // (All of it on it, as big as it gets)
                    d = Math.max(0, BOIL.REACH - big / 2 / Math.hypot(fx, fy)) * Math.sqrt(chanceOf(cell, i, 5 + 3 * round)),
                    o = dotPoints.next(), f = o / 4, {bytes, f:fs} = dotPoints;
                fs[f] = cx + fx * d;
                fs[f + 1] = cy + fy * d;
                fs[f + 2] = z;
                fs[f + 3] = size;
                fs[f + 5] = BOIL.AS;
                fs[f + 6] = Math.max(0, pop);
                rgb255.forEach((v, j) => {bytes[o + 16 + j] = v;});
                bytes[o + 19] = 255 * BOIL.ALPHA;
            }
        }
        return dotPoints.n - from;
    };
    
    /*  The scene's lights (see GLOW_LIGHT) as they are at time now (ms), those that reach
        view ([x0, y0, x1, y1], world), no more than GLOWS_MOST, the nearest the middle of
        it first: each swelling slowly, or restless, flickering, or steady; and one that waxes
        and wanes (wave: see Fixtures.glowOf) as bright as it is this turn, come to it from
        the last turn's over WAVE_MS from when the turn was first drawn. tokens: the
        pieces there, some with a light on them (light: see Render.standing). */
    const waveNow = {turn:null, at:0};
    const glowsNow = (now, [x0, y0, x1, y1], tokens) => {
        const {turn} = game;
        if (waveNow.turn !== turn) {
            // (On from the turn before it: not a jump, from a game loaded or a turn long past)
            waveNow.at = ANIM.on && waveNow.turn === turn - 1 ? now : -Infinity;
            waveNow.turn = turn;
        }
        const u = clamp((now - waveNow.at) / WAVE_MS, 0, 1), eased = u * u * (3 - 2 * u),
            levelOf = ({wave, seen}) => !wave ? 1 : seen !== null ? pkg.glowLevel(wave, seen) : pkg.glowLevel(wave, turn - 1) * (1 - eased) + pkg.glowLevel(wave, turn) * eased;
        const carried = tokens.filter(q => q.light).map(({x, y, z, h, light, map}) => glowAt(light, ambientOf(map), x - scene.x, y - scene.y, z + h * GLOW_CARRIED)),
            near = [...scene.glows ?? [], ...carried].map(q => ({q, level:levelOf(q), x:q.x + scene.x, y:q.y + scene.y}))
            .filter(({q, level, x, y}) => level > 0 && x > x0 - q.radius && x < x1 + q.radius && y > y0 - q.radius && y < y1 + q.radius);
        if (near.length > GLOWS_MOST) {
            const far = ({x, y}) => (x - (x0 + x1) / 2) ** 2 + (y - (y0 + y1) / 2) ** 2;
            near.sort((a, b) => far(a) - far(b)).length = GLOWS_MOST;
        }
        // (What's out of sight is as it was last seen: no need to draw it again for that)
        // (Nor what's coming to how bright it is this turn, once it's come: those dark now too)
        if (ANIM.on && P === BOARD && (near.some(({q}) => !q.dim && !q.steady) || u < 1 && scene.glows?.some(q => q.wave && !q.dim))) turning.glow = true;
        const t = now / 1000;
        return near.map(({q, level}) => {
            // (Flickering, it dips now and then, and trembles: not a strobe)
            const k = level * (!ANIM.on || q.steady ? 1 : q.flickers ?
                0.94 - 0.4 * Math.max(0, Math.sin(t * 2.3) * Math.sin(t * 6.1)) + 0.06 * Math.sin(t * 15) : q.restless ? 0.85 + 0.12 * Math.sin(t * 5.3 + q.seed) + 0.1 * Math.sin(t * 8.9 + 2 * q.seed) :
                1 + 0.13 * Math.sin(t * 1.4 + q.seed));
            return {...q, color:q.color.map(v => v * k)};
        });
    };
    
    // What cloud parts ({gas id:%}: see Gases.js) looks like: how much it hides (0 to 1), and
    // its color, each gas's by how much of that's its
    const cloudOf = parts => {
        const list = Object.entries(parts).map(([id, n]) => [pkg.gases.get(id), n]).filter(([gas]) => !!gas),
            of = list.filter(([gas]) => !gas.flame), fire = list.find(([gas]) => gas.flame),
            all = of.reduce((n, [gas, v]) => n + gas.murk * v, 0) || 1,
            color = [0, 0, 0];
        for (const [gas, n] of of) rgb(dataColor(gas.color, '--solid')).slice(0, 3).forEach((v, i) => {color[i] += v * gas.murk * n / all;});
        return {hides:1 - of.reduce((n, [gas, v]) => n * (1 - game.murkOf(gas, v)), 1), color,
            // (How hot a fire: see Fires.js)
            fire:fire && fire[1] >= FLAME.LEAST ? {hot:Math.min(1, fire[1] / 100), color:rgb(dataColor(fire[0].color, '--solid')).slice(0, 3)} : null};
    };
    
    /*  Lays the scene's clouds at time now, in view ([x0, y0, x1, y1], world) as puffs (see
        PUFF) for the shaders: {n, under (how many of them are under the pieces, the first of
        them), data}, or null if there are none. Each cell's thickens or thins to what this
        turn made of it, and stirs, with moves animated. */
    const layPuffs = (now, [x0, y0, x1, y1]) => {
        const {clouds, cloudsWere:were, winds = []} = scene;
        if (!clouds?.size && !were?.size && !winds.length) return null;
        const u = ANIM.on && were ? clamp((performance.now() - scene.turnAt) / PUFF.TURN_MS, 0, 1) : 1, t = ANIM.on ? now / 1000 : 0,
            under = [], over = [], past = PUFF.SIZE,
            // (Each puff's strength: how many lie over any one place hide as much as they should)
            strength = (hides, most) => 1 - (1 - most * hides) ** 0.42,
            burn = (c, hot) => {
                if (hot < 0.02 || c.x < x0 - past || c.x > x1 + past || c.y < y0 - past || c.y > y1 + past) return;
                const many = Math.max(2, Math.round(FLAME.FLAMES * Math.min(1, 0.1 + hot)));
                for (let i = 0; i < many; i++) {
                    const s = c.seed * 5.71 + i * 2.399, own = Math.sin(s * 78.233) * 43758.5453, one = own - Math.floor(own),
                        r = FLAME.SPREAD * Math.sqrt((i + 0.5) / many) * Math.min(1, 0.4 + hot), beat = 2 * Math.PI * (t * FLAME.PACE * (0.7 + 0.6 * one) + one),
                        h = FLAME.LOW + (FLAME.HIGH * hot - FLAME.LOW) * ((i * 4) % many + 0.5) / many + FLAME.JUMP * Math.sin(beat), high = h >= FLAME.OVER;
                    (high ? over : under).push([
                        c.x - scene.x + r * Math.cos(s) + FLAME.SWAY * Math.sin(1.7 * beat), c.y - scene.y + r * Math.sin(s) + FLAME.SWAY * Math.cos(1.3 * beat),
                        c.z + Math.max(0.05, h), (FLAME.SIZE + FLAME.MORE * one) * (0.4 + 0.85 * Math.sqrt(hot)) * (1 + FLAME.PULSE * Math.sin(beat)), ...c.fire.color, high ? 0.55 : 0.9, one, FLAME.AS
                    ]);
                }
            },
            // (A wind's streaks, or an updraft's rings: see WIND)
            blow = w => {
                if (w.x < x0 - past || w.x > x1 + past || w.y < y0 - past || w.y > y1 + past) return;
                const rnd = n => {
                        const v = Math.sin(w.seed * 5.71 + n * 78.233) * 43758.5453;
                        return v - Math.floor(v);
                    },
                    dense = WIND.DENSE * (w.dim ? 0.5 : 1);
                if (w.shaft) {
                    const color = w.shaft > 0 ? WIND.UP : WIND.DOWN, [foot, head] = WIND.SHAFT_WIDE,
                        strong = WIND.SHAFT_BRIGHT * (w.dim ? 0.5 : 1) * (w.on ? 1 : 0.3);
                    under.push([w.x - scene.x, w.y - scene.y, w.z + 0.02, 2 * HEX_RADIUS, ...color, 0.6 * strong, 0, WIND.AS_HEX]);
                    for (let i = 0; i < WIND.SHAFT; i++) {
                        const run = ((w.on ? t : 0) * WIND.SHAFT_PACE + i / WIND.SHAFT) % 1, at = w.shaft > 0 ? run : 1 - run, z = 0.05 + WIND.SHAFT_TO * at,
                            // (Swaying as it goes, more the higher)
                            turn = t * 1.7 + 5 * at + w.seed;
                        (z > 0.8 ? over : under).push([
                            w.x - scene.x + 0.1 * at * Math.cos(turn), w.y - scene.y + 0.1 * at * Math.sin(turn), w.z + z, foot + (head - foot) * at, ...color,
                            strong * Math.sin(Math.PI * (0.12 + 0.88 * at)), 0, WIND.AS_RING
                        ]);
                    }
                } else if (w.lift === undefined) {
                    for (let i = 0; i < WIND.STREAKS; i++) {
                        const at = (t * WIND.PACE * (0.8 + 0.5 * rnd(i + 1)) + rnd(i + 11)) % 1, along = at - 0.5, side = rnd(i + 21) - 0.5,
                            z = WIND.LOW + (WIND.HIGH - WIND.LOW) * rnd(i + 31);
                        (z >= PUFF.OVER ? over : under).push([
                            w.x - scene.x + along * w.ux - 0.85 * side * w.uy, w.y - scene.y + along * w.uy + 0.85 * side * w.ux, w.z + z,
                            WIND.LONG, ...WIND.COLOR, dense * Math.sin(Math.PI * at), Math.atan2(w.uy, w.ux), WIND.AS_STREAK
                        ]);
                    }
                } else {
                    const marked = w.mark[3] > 0;
                    under.push([
                        w.x - scene.x, w.y - scene.y, w.z, 2 * HEX_RADIUS, ...marked ? w.mark.slice(0, 3).map(v => v / 255) : WIND.COLOR,
                        (marked ? WIND.MARKED : WIND.HEX * w.lift) * (w.dim ? 0.5 : 1), 0, WIND.AS_HEX
                    ]);
                    for (let i = 0; i < WIND.RINGS; i++) {
                        const at = ((w.moves ? t : 0) * WIND.RISE + rnd(1) + i / WIND.RINGS) % 1, z = -WIND.DEEP + (WIND.DEEP + WIND.OVER) * at;
                        (z > 0.2 ? over : under).push([
                            w.x - scene.x, w.y - scene.y, w.z + z, 0.45 + 0.55 * at, ...WIND.COLOR,
                            WIND.BRIGHT * (w.dim ? 0.5 : 1) * w.lift * Math.sin(Math.PI * at), 0, WIND.AS_RING
                        ]);
                    }
                }
            },
            lay = (c, hides) => {
                if (hides < 0.01 || c.x < x0 - past || c.x > x1 + past || c.y < y0 - past || c.y > y1 + past) return;
                for (let i = 0; i < PUFF.PUFFS; i++) {
                    const s = c.seed * 7.13 + i * 2.399, up = ((i * 2) % PUFF.PUFFS + 0.5) / PUFF.PUFFS,
                        r = PUFF.SPREAD * Math.sqrt((i + 0.5) / PUFF.PUFFS), h = PUFF.LOW + (PUFF.HIGH - PUFF.LOW) * up,
                        own = Math.sin(s * 12.9898) * 43758.5453, one = own - Math.floor(own), high = h >= PUFF.OVER;
                    (high ? over : under).push([
                        c.x - scene.x + r * Math.cos(s) + PUFF.DRIFT * Math.sin(t * PUFF.PACE * (0.7 + one) + s),
                        c.y - scene.y + r * Math.sin(s) + PUFF.DRIFT * Math.cos(t * PUFF.PACE * (1.3 - one) + 2 * s),
                        c.z + h, PUFF.SIZE + PUFF.MORE * one, ...c.color, strength(hides, high ? PUFF.OVERS : PUFF.DENSE), one, c.light
                    ]);
                }
            };
        for (const [k, c] of clouds) {
            const w = u < 1 ? were.get(k) : null, was = w?.hides ?? 0, hot = w?.fire?.hot ?? 0;
            lay(c, was + (c.hides - was) * (w || u < 1 ? u : 1));
            if (c.fire) burn(c, hot + (c.fire.hot - hot) * (w || u < 1 ? u : 1)); else if (w?.fire) burn(w, hot * (1 - u));
        }
        if (u < 1) {
            for (const [k, c] of were) {
                if (clouds.has(k)) continue;
                lay(c, c.hides * (1 - u));
                if (c.fire) burn(c, c.fire.hot * (1 - u));
            }
        }
        for (const w of winds) blow(w);
        const all = [...under, ...over];
        if (ANIM.on && P === BOARD && all.length) turning.glow = true;
        return all.length ? {n:all.length, under:under.length, data:new Float32Array(all.flat())} : null;
    };
    
    // ---- Drawing ----
    // What a scene's made from, as far as it's quick to tell, more its own; and whether the
    // one being drawn was made from the same
    // (Under the sky, how light it is, a step at a time: it's kept with each cell)
    const dayLit = () => game.world.maps.some(m => m?.daylight) ? pkg.skyOf(game.turn).light.map(v => Math.round(v * 100)).join() : '';
    const madeFrom = (...more) => [
            game.world.version, game.stepHeightOf(game.getPlayerCore() ?? null), game.world.remembered.size, game.gameMap.id, game.gameMap.seenCells.size, game.cellsInSight(),
            cfg.VISION.fog, cfg.DARKNESS, SHADOW.on, ...shadowSign(), dayLit(), cam.size >= GRID_MIN_SIZE, cam.size < K.HEAP_MIN_SIZE, V.dpr, game.glides.size ? performance.now() : 0, ...more
        ],
        madeSame = key => !!scene.key && key.every((q, i) => q === scene.key[i]);
    
    /*  Draws the board's terrain, what's on it and its marks at time now, on the board's
        canvas, all of it (the background too): windows, what's seen through bridges (see
        Render.windowsNow); tokens, the pieces there (see layTokens). Returns the marks' keys
        it drew. */
    const drawScene = (now, windows, tokens = []) => {
        if (on()) partsOf();
        const {W, H} = V,
            sight = game.cellsInSight(),
            at = [cam.x, cam.y, cam.size].join(),
            moved = at !== scene.at,
            rect = region(),
            key = madeFrom(rect, windows),
            changed = !madeSame(key);
        if (V.asked) BOARD.scene.stale = CELLS.scene.stale = true;
        V.asked = false;
        // (Made again if it may have changed: at once if it surely has, or the view's gone
        // past it; else once the camera's still)
        if (changed || (scene.stale && !moved)) {
            const t0 = performance.now();
            build({
                key, portal:windows.portal, cells:[...pkg.hex.visibleCells(...rect)],
                mx:Math.round((rect[0] + rect[2]) / 2), my:Math.round((rect[1] + rect[3]) / 2)
            });
            meter.built = performance.now() - t0;
        }
        scene.at = at;
        if (scene.stale) V.again();
        // (Cells never seen: the background, under the fog)
        const back = rgb(dataColor(sight ? '--bg' : game.baseSurface(game.gameMap)?.fillColor || '--bg')),
            veil = sight ? rgb(css('--fog')) : [0, 0, 0, 0],
            light = lightOf(game.gameMap);
        if (!S.it) {
            sayWhy('board-no-webgl');
            return NO_MARKS;
        }
        paint(now, {
            tokens, view:viewRect(), w:W, h:H, texels:Math.max(W, H) * V.dpr > 1600 ? 4096 : 2048,
            back:[...[0, 1, 2].map(i => light[i] * (back[i] + (veil[i] - back[i]) * veil[3])), 1]
        });
        V.ctx.drawImage(S.it.canvas, 0, 0, W, H);
        // (With the board's depths still there: what's in front of a cloud hides it)
        S.cloudy = !!S.above;
        if (S.above) {
            const {canvas, overhead} = S.it, c = overhead.getContext('2d');
            S.above();
            if (overhead.width !== canvas.width || overhead.height !== canvas.height) {
                overhead.width = canvas.width;
                overhead.height = canvas.height;
            } else {
                c.clearRect(0, 0, canvas.width, canvas.height);
            }
            c.drawImage(canvas, 0, 0);
            S.above = null;
        }
        drawBars(V.ctx);
        return scene.taken;
    };
    
    /*  Draws the Inventory's hexes (Maynard, 12-21): cells ([{x, y}]), their terrain and
        what's on them, on the canvas context c, the camera set over them (in View.drawInto:
        see Render.renderCells). Nothing round them, but the shadows of what's there. */
    const drawCells = (c, cells, now, tokens = []) => {
        if (!on()) return;
        try {
            drawingOf(CELLS, () => {
                partsOf();
                const key = madeFrom(cam.x, cam.y, cam.size, cells.map(q => pkg.cellKey(q.x, q.y)).join()),
                    {canvas} = S.it, {dpr} = V;
                if (scene.stale || !madeSame(key)) {
                    const there = new Set(cells.map(q => pkg.cellKey(q.x, q.y))), [ux, uy] = shadowDir(),
                        {x, y} = pkg.hex.cellAtWorld(cam.x, cam.y);
                    build({
                        key, portal:NO_PORTAL, cells, mx:x, my:y,
                        // (What's toward the light of them, as far as a long shadow reaches)
                        casters:pkg.hex.disk(x, y, CASTERS_REACH).filter(q => {
                            const [wx, wy] = pkg.hex.center(q.x, q.y), dx = wx - cam.x, dy = wy - cam.y;
                            return !there.has(pkg.cellKey(q.x, q.y)) && dx * ux + dy * uy < 1.5 && Math.abs(dx * uy - dy * ux) < 3;
                        })
                    });
                }
                // (Its middle's at the middle of the board's view on c: see View.drawInto; put on
                // whole pixels there, and what's drawn off by as much)
                const half = Math.ceil(CELLS_ACROSS * cam.size * dpr / 2), px = 2 * half, r = half / dpr / cam.size + 1,
                    m = c.getTransform(),
                    left = m.a * V.W / 2 + m.e - half, top = m.d * V.H / 2 + m.f - half,
                    [ax, ay] = [Math.round(left), Math.round(top)];
                paint(now, {
                    tokens, view:[cam.x - r, cam.y - r, cam.x + r, cam.y + r], w:px / dpr, h:px / dpr, texels:2048, back:[0, 0, 0, 0],
                    shift:[(left - ax) / half, (ay - top) / half]
                });
                c.save();
                c.setTransform(1, 0, 0, 1, 0, 0);
                c.drawImage(canvas, 0, 0, px, px, ax, ay, px, px);
                c.restore();
                drawBars(c);
            });
        } catch (err) {
            failed(err);
        }
    };
    
    /*  Draws the scene (of the picture being drawn) at time now, as the camera has it, at the
        top left of the WebGL canvas, w by h px: view, the world it shows, [x0, y0, x1, y1];
        texels, how big its shadows' picture is; back, the color behind it all, [r, g, b, a];
        shift, how far off the middle of it the view's is, [x, y], of half of it, up. */
    const paint = (now, {tokens, view, w:W, h:H, texels, back, shift = [0, 0]}) => {
        const it = S.it, {gl, canvas} = it, parts = partsOf(), {dpr} = V;
        for (const q of scene.turning) {
            // (Turning: drawn on their tiles again)
            if (!tiles.at.has(q.f ? 'rings' + pkg.cellKey(q.f.x, q.f.y) : q.key)) continue;
            if (q.f) {
                ringsTile(q);
            } else if (ANIM.on) {
                tileFor(q.key, q.x, q.y, q.z, null, (c, sx, sy, s) => drawFlat(q.on, now, sx, sy, s));
            }
        }
        layBubbles(now);
        const boils = layBoils(now), drifts = dotPoints.n - boils;
        layTokens(tokens);
        const glows = glowsNow(now, view, tokens), puffs = layPuffs(now, view);
        
        const pw = Math.max(1, Math.round(W * dpr)), ph = Math.max(1, Math.round(H * dpr));
        // (The board's as big as it is; the Inventory's hexes on a corner of it)
        if (P === BOARD ? canvas.width !== pw || canvas.height !== ph : canvas.width < pw || canvas.height < ph) {
            canvas.width = P === BOARD ? pw : Math.max(canvas.width, pw);
            canvas.height = P === BOARD ? ph : Math.max(canvas.height, ph);
        }
        const h = V.cameraHeight(), focus = focusZ(), cut = cutZ(),
            [ux, uy] = shadowDir(),
            {length, strength, up} = shadowLight(),
            shadow = rgb(SHADOW.color),
            shaded = SHADOW.on && strength > 0,
            tall = tokens.reduce((most, q) => Math.max(most, q.z + q.h), focus),
            zLow = Math.min(scene.zLow, focus) - 1, zHigh = Math.max(Math.min(Math.max(scene.zHigh, tall), cut), focus) + 1,
            // (How far from the camera the nearest and farthest are, of the focus's)
            near = Math.max(0.05, 1 - (Math.min(zHigh, cut) - focus) / h - 0.02), far = 1 - (zLow - focus) / h + 0.02,
            // What the shadows' picture covers: the view, and what falls on it from outside
            reach = length * (zHigh - zLow),
            lx = (view[0] + view[2]) / 2 - scene.x, ly = (view[1] + view[3]) / 2 - scene.y,
            mid = length * (zHigh + zLow) / 2,
            across = Math.max(view[2] - view[0], view[3] - view[1]) + reach + 1,
            set = ({program, at:u}, more) => {
                gl.useProgram(program);
                const all = {
                    u_cam:[cam.x - scene.x, cam.y - scene.y], u_shift:shift, u_size:[2 * cam.size / W, 2 * cam.size / H], u_eye:[h, focus, cut],
                    u_far:[(far + near) / (far - near), -2 * far * near / (far - near)],
                    u_light:[ux * length, uy * length, zLow, zHigh],
                    u_lit:[lx + ux * mid, ly + uy * mid, 2 / across, 2 / across],
                    u_shadow:shaded ? [...shadow.slice(0, 3), shadow[3] * strength] : [0, 0, 0, 0], u_facing:[ux * up, uy * up], u_texels:texels, u_cut:cut,
                    u_grow:0.5 / (cam.size * HEX_RADIUS), u_px:cam.size, u_dpr:dpr,
                    // (How far above a side what shades it has to be, m: a couple of the
                    // picture's px along the light)
                    u_sides:cfg.SIDE_SHADOWS ? 0.1 + 2 * across / texels / length : 0,
                    u_fog:rgb(css('--fog')), u_grid:rgb(css('--grid')), u_ledge:rgb(css('--ledge')),
                    u_tile:[scene.tilePx / tiles.atlas, 0], u_view:[W, H], u_line:[K.ITEM_LINE, K.ITEM_LINE_MIN],
                    u_warmAt:scene.warmAt ?? [0, 0, 0, 0], u_time:ANIM.on ? now / 1000 % 3600 : 0, ...more
                };
                for (const [name, v] of Object.entries(all)) {
                    if (!(name in u)) continue;
                    if (typeof v === 'number') {
                        gl.uniform1f(u[name], v);
                    } else {
                        gl['uniform' + v.length + 'f'](u[name], ...v);
                    }
                }
                if (u.u_normals) gl.uniform2fv(u.u_normals, NORMALS.flat());
                ['u_atlas', 'u_depths', 'u_warm'].forEach((name, i) => {if (u[name]) gl.uniform1i(u[name], i);});
                if (u.u_glows) {
                    gl.uniform1i(u.u_glows, glows.length);
                    if (glows.length) {
                        gl.uniform4fv(u.u_glowAt, glows.flatMap(q => [q.x, q.y, q.z, q.radius]));
                        gl.uniform4fv(u.u_glowColor, glows.flatMap(q => [...q.color, q.restless ? 1 : 0]));
                    }
                }
                if (u.u_count) {
                    gl.uniform1i(u.u_count, levels.length);
                    if (levels.length) gl.uniform1fv(u.u_levels, levels.map(v => v.to / 255));
                }
            },
            corners = COLUMN.length / 4,
            levels = shaded ? scene.levels ?? [] : [],
            {shown} = scene;
        
        shadowPicture(parts, texels, Math.max(1, levels.length));
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        if (levels.length) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, it.fromLight);
            gl.viewport(0, 0, texels, texels);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
            levels.forEach(({from, to, cells, meshes}, i) => {
                gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, parts.depths, 0, i);
                gl.clear(gl.DEPTH_BUFFER_BIT);
                if (cells) {
                    set(it.cellShadow, {u_grow:0, u_level:[from, to]});
                    gl.bindVertexArray(parts.cellShape);
                    gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, scene.cells);
                }
                if (meshes) {
                    set(it.meshShadow, {u_level:[from, to]});
                    gl.bindVertexArray(parts.meshShape);
                    gl.drawArrays(gl.TRIANGLES, 0, scene.solids + scene.clears);
                }
                // (The tokens, in the strongest: the ground's there, if nothing else is)
                if (!i && tokenPoints.n) {
                    set(it.meshShadow, {u_level:[0, 255]});
                    gl.bindVertexArray(parts.tokenShape);
                    gl.bindBuffer(gl.ARRAY_BUFFER, parts.tokenBuffer);
                    gl.bufferData(gl.ARRAY_BUFFER, tokenPoints.used(), gl.STREAM_DRAW);
                    gl.drawArrays(gl.TRIANGLES, 0, tokenPoints.n);
                }
            });
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
        
        gl.viewport(0, canvas.height - ph, pw, ph);
        gl.clearColor(...back);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, parts.warm);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, parts.depths);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, parts.atlas);
        if (shown.cells) {
            set(it.cell);
            gl.bindVertexArray(parts.cellShape);
            gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, shown.cells);
        }
        if (shown.solids) {
            set(it.mesh);
            gl.bindVertexArray(parts.meshShape);
            gl.drawArrays(gl.TRIANGLES, 0, shown.solids);
        }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        if (dotPoints.n) {
            gl.bindVertexArray(parts.dotShape);
            gl.bindBuffer(gl.ARRAY_BUFFER, parts.dotBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, dotPoints.used(), gl.STREAM_DRAW);
        }
        const drawDots = (from, n) => {
            if (!n) return;
            set(it.dot);
            gl.bindVertexArray(parts.dotShape);
            gl.depthMask(false);
            gl.drawArrays(gl.POINTS, from, n);
            gl.depthMask(true);
        };
        drawDots(0, drifts);
        if (shown.clears) {
            // (See-through ones: their far sides, seen through their near, left out)
            set(it.mesh);
            gl.bindVertexArray(parts.meshShape);
            gl.enable(gl.CULL_FACE);
            gl.cullFace(gl.BACK);
            gl.frontFace(gl.CW);
            gl.drawArrays(gl.TRIANGLES, scene.solids, shown.clears);
            gl.disable(gl.CULL_FACE);
        }
        // (On what's drawn see-through: a slime puddle)
        drawDots(drifts, boils);
        if (scene.lines) {
            set(it.line);
            gl.bindVertexArray(parts.lineShape);
            gl.drawArrays(gl.TRIANGLES, 0, scene.lines);
        }
        // (What's in the air, but what's over the pieces: see drawClouds)
        const drawPuffs = (from, n) => {
            set(it.puff);
            gl.bindVertexArray(parts.puffShape);
            gl.depthMask(false);
            gl.bindBuffer(gl.ARRAY_BUFFER, parts.puffBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, puffs.data.subarray(from * PUFF_FLOATS, (from + n) * PUFF_FLOATS), gl.STREAM_DRAW);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
            gl.depthMask(true);
        };
        if (puffs?.under) drawPuffs(0, puffs.under);
        // (The lights' own haze, over it all but what's in front)
        if (glows.length) {
            gl.bindVertexArray(it.nothing);
            gl.depthMask(false);
            for (const q of glows) {
                if (q.z > cut) continue;
                const k = q.dim ? 0.2 : 0.5;
                set(it.halo, {u_at:[q.x, q.y, q.z, q.radius * HALO_WIDE], u_color:[...q.color.map(v => v * k), q.restless ? 1 : 0]});
                gl.drawArrays(gl.POINTS, 0, 1);
            }
            gl.depthMask(true);
        }
        // (What's over the pieces: the board's on a picture of its own, for once they're drawn;
        // the Inventory's hexes', with the rest)
        const above = puffs ? puffs.n - puffs.under : 0;
        if (P !== BOARD) {
            if (above) drawPuffs(puffs.under, above);
        } else {
            S.above = above > 0 ? () => {
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
                drawPuffs(puffs.under, above);
                gl.bindVertexArray(null);
            } : null;
        }
        gl.bindVertexArray(null);
    };
    
    /*  Draws what's in the air over the pieces (see PUFF, OVER) on c, the pieces drawn: from
        what the board was last drawn with (see drawScene). */
    const drawClouds = c => {
        if (S.cloudy) c.drawImage(S.it.overhead, 0, 0, V.W, V.H);
    };
    
    // Bars across the middle of what's damaged in the scene, how much it has left, over it,
    // on c (a creature generator's too, only then: Maynard, 12-28, it gave it away as a threat)
    const drawBars = c => {
        const cut = cutZ();
        for (const {x, y, z, hp, of} of scene.bars) {
            const zc = Math.min(z, cut), s = cam.size * scaleAt(zc);
            if (!(hp < of) || s < 22) continue;
            const [sx, sy] = worldToScreen(x + scene.x, y + scene.y, zc), w = s * 0.56, bh = Math.max(3, s * 0.06);
            c.fillStyle = css('--grid');
            c.fillRect(sx - w / 2, sy - bh / 2, w, bh);
            c.fillStyle = css('--dmg');
            c.fillRect(sx - w / 2, sy - bh / 2, w * Math.max(0, hp) / of, bh);
        }
    };
    
    /*  The cell seen at (sx, sy) on the screen (see View.cellAt), as the board was last drawn:
        down the line from the camera through it, the first cell's top (or side), or
        fixture, it meets: {x, y, over (whether it's seen through a bridge: it's the cell
        over there)}, or null if there's none (you know of). */
    const pick = (sx, sy) => {
        if (!BOARD.scene.key) return null;
        const cut = cutZ(), seen = game.gameMap.seenCells, fog = cfg.VISION.fog,
            low = scene.zLow - 0.1, high = Math.min(cut, scene.zHigh + 0.05), STEP = 0.05;
        let best = null;
        for (let z = high; z >= low && !best; z -= STEP) {
            const [wx, wy] = screenToWorld(sx, sy, z), c = pkg.hex.cellAtWorld(wx, wy), over = scene.portal?.get(pkg.cellKey(c.x, c.y)),
                x = over ? over[0] : c.x, y = over ? over[1] : c.y;
            if ((!fog || seen.has(pkg.cellKey(x, y))) && cellZ(x, y) >= z - 1e-6) best = {x, y, over:!!over, z};
        }
        for (const p of scene.prisms ?? []) {
            for (let z = Math.min(cut, p.z1); z >= p.z0 && z > (best?.z ?? -Infinity); z -= STEP) {
                const [wx, wy] = screenToWorld(sx, sy, z), px = wx - scene.x, py = wy - scene.y;
                let inside = false;
                for (let i = 0, j = p.foot.length - 1; i < p.foot.length; j = i++) {
                    const [ax, ay] = p.foot[i], [bx, by] = p.foot[j];
                    if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
                }
                if (inside) {
                    best = {x:p.x, y:p.y, over:game.mapAt(p.x, p.y) !== game.gameMap, z};
                    break;
                }
            }
        }
        return best && {x:best.x, y:best.y, over:best.over};
    };
    
    // Puts what's said by text key (i18n; vars, what's in it) where the board would be drawn,
    // on its background
    const NO_MARKS = new Set(),
        sayWhy = (key, vars = {}) => {
            const {ctx, W, H} = V;
            ctx.save();
            ctx.fillStyle = css('--bg');
            ctx.fillRect(0, 0, W, H);
            ctx.font = '14px ' + pkg.theme.canvasFont;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = css('--ink');
            myt.I18N.get(key, vars).split('\n').forEach((text, i) => ctx.fillText(text, W / 2, H / 4 + 22 * i, W - 40));
            ctx.restore();
        },
        
        // It went wrong: said in the console, once if it goes on
        failed = err => {
            if (String(err) !== S.error) console.error('The board could not be drawn', err);
            S.error = String(err);
        },
        
        // drawScene; if it goes wrong, the board says so, and it's made afresh next time
        drawOrSay = (now, windows, tokens) => {
            try {
                const drew = drawScene(now, windows, tokens);
                S.error = null;
                return drew;
            } catch (err) {
                failed(err);
                scene.key = null;
                sayWhy('board-failed', {error:S.error});
                return NO_MARKS;
            }
        },
        
        // ---- Starting it, and seeing how it does ----
        // Whether there's WebGL2 to draw with (started the first time it's asked)
        on = () => {
            if (S.it === null) {
                S.it = setUp();
                if (!S.it) console.info('No WebGL2 here, so the board\'s terrain can\'t be drawn');
            }
            return !!S.it;
        },
        
        /*  From the console, hc.glBoard.bench(): how long a frame takes, ms, panning about at
            each zoom, the graphics card's work waited for. */
        bench = ({zooms = [140, 56, 30, 16, 8], frames = 40} = {}) => {
            const was = {x:cam.x, y:cam.y, size:cam.size, following:V.following()},
                // (What waits for it: a bit of the board copied to a canvas that's read. Not
                // the board's read itself: read often, a canvas is kept off the graphics card)
                bit = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
            V.follow(false);
            const out = zooms.map(size => {
                const took = [];
                for (let i = -5; i < frames; i++) {
                    V.panTo(was.x + 2 * Math.sin(i / 6), was.y + 2 * Math.cos(i / 6), false, size);
                    V.asked = false;
                    const t0 = performance.now();
                    V.render(t0);
                    bit.drawImage(V.canvas, 0, 0, 1, 1);
                    bit.getImageData(0, 0, 1, 1);
                    if (i >= 0) took.push(performance.now() - t0);
                }
                took.sort((a, b) => a - b);
                return {'px a hex':size, frame:Number(took[took.length >> 1].toFixed(1)), cells:scene.cells, 'made in':Number(meter.built.toFixed(1))};
            });
            V.panTo(was.x, was.y, false, was.size);
            V.follow(was.following);
            console.table(out);
            return out;
        };
    
    pkg.glBoard = {on, drawScene:drawOrSay, drawCells, drawClouds, region, pick, bench, scene, tiles, cells:CELLS, state:S};
})(hc);
