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
        cut out.
        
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
        {
            CORNERS, NORMALS, HEX_APOTHEM, HEX_RADIUS, dataColor, rgbaOf, shadowDir, solidFillAlpha,
            footprintsOf, turning
        } = K,
        
        // The atlas (see tileFor): how big it is, px; how much of the board a tile covers, in
        // hexes; and the least and most a hex on one is drawn at, px
        BOARD_ATLAS = 4096,
        CELLS_ATLAS = 1024, // (and the Inventory's hexes': see drawCells)
        TILE_SPAN = 1.24,
        TILE_MIN = 12,
        TILE_MAX = 400,
        
        // The most layers the shadows' picture has (see shadowPicture)
        SHADOW_LEVELS = 6,
        
        // The most lights drawn at once (the nearest the middle of the view: see glowsNow), and
        // how far above what gives it off one is, and how wide its haze is, of its radius. (Was
        // 16: the undercroft has twenty-four altars lit, near together, 12-24)
        GLOWS_MOST = 40,
        WAVE_MS = 900, // how long one that waxes and wanes takes to come to a turn's brightness (see glowsNow)
        GLOW_UP = 0.35,
        // The same for one lying on the ground, m; and how far up a piece it carries one, of
        // its height
        GLOW_LYING = 0.2, GLOW_CARRIED = 0.6,
        HALF_SQRT3 = Math.sqrt(3) / 2, // (how far apart the rows of cells are)
        // How far up (or down) from lava its light reaches, m; and how fast more of it's more
        // light (see layWarmth)
        WARM_UP = 3, WARM_MUCH = 0.35,
        HALO_WIDE = 0.8,
        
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
        // swelling by PULSE of its size as it does, and its ragged edge as quick as CHURN (all of
        // it slower and less than it was: Maynard, 12-23); AS, what a puff's light
        // is to say it's a flame, and gives its own; LEAST, the least there is of it to be seen, %
        FLAME = {FLAMES:9, SIZE:0.5, MORE:0.35, SPREAD:0.4, LOW:0.1, HIGH:1.1, OVER:0.75, JUMP:0.07, PACE:0.6, SWAY:0.03, PULSE:0.07, CHURN:0.55, AS:2, LEAST:6},
        // Winds (see layPuffs, Winds.js; Maynard, 12-23): a steady one's STREAKS a cell, each LONG
        // cells long, crossing it PACE times a second or so, LOW to HIGH m over it, as strong as
        // DENSE; an updraft's RINGS, each rising from DEEP m under where it holds you to OVER m
        // above, RISE times a second or so, growing as it goes, as strong as BRIGHT; one dying down, or still, DYING
        // or STILL of that; and its hex, as strong as HEX, or with a mark on it (a step you could
        // take), MARKED, in the mark's color. A wind that carries you off (a teleporter's look: see
        // Teleporters.js), SHAFT rings, from the ground to SHAFT_TO m up, SHAFT_WIDE across at the
        // foot and the top, going UP or DOWN, in those colors. AS, what a puff's light is to say it's a streak, a
        // ring, or a hex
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
        // How thick a ramp's or a bridge's deck is (see addDeck), in meters
        DECK_THICK = 0.15,
        
        /*  Shared by the shaders: the camera. A point (x, y, z) (world units from the
            scene's middle, u_origin; z in meters) is on the screen where
            View.worldToScreen puts it: w is how far from the camera it is, of the focus's. */
        CAMERA = `
            uniform vec2 u_cam;    // the middle of the view, from the scene's middle
            uniform vec2 u_shift;  // and how far off the middle of what's drawn on that is, of half of it
            uniform vec2 u_size;   // 2 * px a hex / the view's size
            uniform vec3 u_eye;    // the camera's height over the focus, the focus, the cut (m)
            uniform vec2 u_far;    // the depth's a and b
            vec4 project(vec3 p) {
                float w = max(0.02, 1.0 - (p.z - u_eye.y) / u_eye.x);
                return vec4((p.xy - u_cam) * vec2(u_size.x, -u_size.y) + u_shift * w, u_far.x * w + u_far.y, w);
            }`,
        // (The light's camera: every point on one of its rays at the same place; the highest
        // nearest)
        LIGHT = `
            uniform vec4 u_light;  // the way shadows fall, times their length a meter; and the least and most height (m)
            uniform vec4 u_lit;    // what the shadows' picture covers: its middle, and 2 / how far across
            vec3 inLight(vec3 p) {
                vec2 q = (p.xy + u_light.xy * p.z - u_lit.xy) * u_lit.zw;
                return vec3(q, 1.0 - 2.0 * (p.z - u_light.z) / (u_light.w - u_light.z));
            }`,
        SHADE = `
            uniform highp sampler2DArray u_depths; // (a layer for each strength: see shadowPicture)
            uniform float u_levels[${SHADOW_LEVELS}]; // how strong each layer's shadows are, the strongest first
            uniform int u_count;      // how many layers there are
            uniform vec4 u_shadow;    // its color, how strong (0: none)
            uniform vec2 u_facing;    // the way shadows fall, a unit long
            uniform float u_texels;   // the picture's size, px
            // How much of the light is kept from p (0 to 1): the four pixels round it, by
            // how near each is; at each, by the strongest of what's between p and the light
            // (what's in a shadow gets no darker by a weaker one, nor lighter)
            float shadowAt(vec3 p, float bias) {
                if (u_shadow.a <= 0.0) return 0.0;
                vec3 q = inLight(vec3(p.xy, p.z)) * 0.5 + 0.5;
                float most = 0.5 * (1.0 - 2.0 * (p.z + bias - u_light.z) / (u_light.w - u_light.z)) + 0.5;
                vec2 at = q.xy * u_texels - 0.5, f = fract(at);
                ivec2 i = ivec2(floor(at));
                float s = 0.0;
                for (int k = 0; k < 4; k++) {
                    ivec2 o = ivec2(k & 1, k >> 1), t = clamp(i + o, ivec2(0), ivec2(int(u_texels) - 1));
                    vec2 g = mix(1.0 - f, f, vec2(o));
                    for (int n = 0; n < u_count; n++) {
                        if (texelFetch(u_depths, ivec3(t, n), 0).r < most) {
                            s += g.x * g.y * u_levels[n];
                            break;
                        }
                    }
                }
                return s;
            }
            // A side facing the way n, under a top of color c, in the light: darker than its
            // top, then lit, toward white, where it faces the light, or shaded, toward black,
            // where it faces away, the more the more squarely
            vec3 sideOf(vec3 c, vec2 n) {
                float lit = -dot(n, u_facing);
                vec3 dark = c * 0.85;
                return lit > 0.0 ? mix(dark, vec3(1.0), 0.3 * lit) : mix(dark, vec3(0.0), -0.45 * lit);
            }`,
        /*  Lights (Maynard, 12-22: what an altar gives off; any fixture's glow: see
            Fixtures.glowOf): each a point, its light falling off to nothing at its radius,
            stronger on what faces it. They only add color: nothing's darker without them, and
            nothing stops their light (a wall's far side is lit as well, if it's near enough). */
        GLOW_LIGHT = `
            uniform int u_glows;                      // how many there are
            uniform vec4 u_glowAt[${GLOWS_MOST}];     // each: where it is, and how far it reaches (m)
            uniform vec4 u_glowColor[${GLOWS_MOST}];  // its color, times how strong it is, and whether it's restless
            uniform float u_time;                     // s
            // How much of a restless one's light goes the way d (from it), far of the way out:
            // tongues of it, turning, and never twice alike
            float restless(vec2 d, float far) {
                float a = atan(d.y, d.x);
                float s = sin(a * 3.0 + u_time * 0.7 + far * 5.0) + 0.7 * sin(a * 5.0 - u_time * 1.1 - far * 8.0) + 0.4 * sin(a * 2.0 + u_time * 1.9);
                // (Even right over it, where they'd all meet in a point)
                return mix(0.6, 0.15 + 1.1 * smoothstep(-0.5, 1.4, s), smoothstep(0.05, 0.5, length(d)));
            }
            // The lava's (see layWarmth): each cell's light there, and how high up what gives it
            // is; where the first is, from the scene's middle, and how many there are each way
            uniform sampler2D u_warm;
            uniform vec4 u_warmAt;
            vec3 warmthAt(vec3 p, vec3 n) {
                if (u_warmAt.z < 1.0) return vec3(0.0);
                vec2 d = p.xy + n.xy * 0.3 - u_warmAt.xy;
                float r = d.y / ${HALF_SQRT3.toFixed(6)};
                vec4 m = texture(u_warm, (vec2(d.x - r * 0.5, r) + 0.5) / u_warmAt.zw);
                float up = clamp(abs(p.z - m.a) / ${WARM_UP.toFixed(2)}, 0.0, 1.0);
                return m.rgb * (1.0 - up * up) * (1.0 - up * up);
            }
            // Color c at p, facing the way n, where the light there is anyway is ambient (0 to 1:
            // its map's, see GameMap.light), in that and theirs: they bring back what the dark
            // hides, and add their own color
            vec3 glowOn(vec3 c, vec3 p, vec3 n, float ambient) {
                vec3 sum = warmthAt(p, n);
                for (int i = 0; i < u_glows; i++) {
                    vec3 d = u_glowAt[i].xyz - p;
                    float l = length(d), far = l / u_glowAt[i].w;
                    if (far >= 1.0) continue;
                    float a = (1.0 - far * far) * (1.0 - far * far) * (0.4 + 0.6 * max(0.0, dot(n, d) / max(l, 0.001)));
                    if (u_glowColor[i].a > 0.5) a *= restless(-d.xy, far);
                    sum += u_glowColor[i].rgb * a;
                }
                // (Less where it's light already, so it keeps its color)
                return c * min(vec3(1.0), ambient + 1.2 * sum) + sum * (0.35 + c) * (1.0 - 0.75 * c);
            }`,
        // The haze round a light itself: a point, as wide as it's to look, always over what's
        // behind it
        HALO_VS = `#version 300 es
            precision highp float;
            ${CAMERA}
            uniform vec4 u_at;           // where, and how far across (m)
            uniform float u_px, u_dpr;
            void main() {
                gl_Position = project(u_at.xyz);
                gl_PointSize = max(1.0, u_at.w * u_px * u_dpr / gl_Position.w);
            }`,
        HALO_FS = `#version 300 es
            precision highp float;
            uniform vec4 u_color;        // its color, times how strong it is, and whether it's restless
            uniform float u_time;
            out vec4 color;
            void main() {
                vec2 d = (gl_PointCoord - 0.5) * 2.0;
                float l = length(d), a = max(0.0, 1.0 - l);
                a *= a;
                if (u_color.a > 0.5) {
                    float w = atan(d.y, d.x);
                    a *= mix(0.8, 0.45 + 0.75 * smoothstep(-0.8, 1.4, sin(w * 4.0 + u_time * 1.3 + l * 6.0) + 0.6 * sin(w * 7.0 - u_time * 1.7)), smoothstep(0.0, 0.5, l));
                }
                color = vec4(u_color.rgb * a, 0.0); // (added to what's there)
            }`,
        
        // A puff of what's in the air (see PUFF): a square lying at its height, its soft round
        // shape, ragged and stirring, in the fragments
        PUFF_VS = `#version 300 es
            precision highp float;
            ${CAMERA}
            layout(location=0) in vec4 i_at;     // its middle, and how far across it is (m)
            layout(location=1) in vec4 i_color;  // its color, and how strong it is
            layout(location=2) in vec2 i_more;   // a number of its own, and how light it is there
            out vec2 v_from;
            out vec3 v_at;
            flat out vec4 v_color;
            flat out vec2 v_more;
            void main() {
                v_from = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
                v_at = vec3(i_at.xy + v_from * i_at.w * 0.5, min(i_at.z, u_eye.z));
                v_color = i_color;
                v_more = i_more;
                gl_Position = project(v_at);
            }`,
        PUFF_FS = `#version 300 es
            precision highp float;
            ${GLOW_LIGHT}
            in vec2 v_from;
            in vec3 v_at;
            flat in vec4 v_color;
            flat in vec2 v_more;
            out vec4 color;
            float hash(vec2 p) {
                p = fract(p * vec2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return fract(p.x * p.y);
            }
            float noise(vec2 p) {
                vec2 i = floor(p), f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
            }
            void main() {
                float l = length(v_from);
                if (l >= 1.0) discard;
                if (v_more.y > 4.5) {
                    // Where an updraft holds you: its hex (its quad HEX_RADIUS each way)
                    vec2 q = abs(v_from) * ${HEX_RADIUS.toFixed(6)};
                    float a = v_color.a * (1.0 - smoothstep(${(HEX_APOTHEM * 0.95).toFixed(6)}, ${(HEX_APOTHEM * 0.99).toFixed(6)}, max(q.x, q.x * 0.5 + q.y * 0.866025)));
                    color = vec4(v_color.rgb * a, a);
                    return;
                }
                if (v_more.y > 3.5) {
                    // An updraft's ring
                    float a = v_color.a * smoothstep(0.45, 0.8, l) * (1.0 - smoothstep(0.8, 1.0, l));
                    color = vec4(v_color.rgb * a, a * 0.5);
                    return;
                }
                if (v_more.y > 2.5) {
                    // A streak of wind, the way v_more.x is, thinning to its ends
                    vec2 u = vec2(cos(v_more.x), sin(v_more.x));
                    float along = dot(v_from, u), off = abs(dot(v_from, vec2(-u.y, u.x))),
                        a = v_color.a * (1.0 - smoothstep(0.012, 0.05, off)) * (1.0 - along * along) * smoothstep(-1.0, 0.6, along);
                    color = vec4(v_color.rgb * a, a * 0.5);
                    return;
                }
                if (v_more.y > 1.5) {
                    // A flame: ragged, quick, its heart the brightest, and lit by nothing but itself
                    vec2 q = v_from * 1.9 + v_more.x * vec2(23.0, 41.0);
                    float t = u_time * ${FLAME.CHURN}, n = 0.6 * noise(q + t * vec2(0.9, 1.7)) + 0.4 * noise(q * 2.4 - t * vec2(2.1, 1.3)),
                        heart = 1.0 - l + 1.1 * (n - 0.5), a = v_color.a * smoothstep(0.12, 0.5, heart);
                    vec3 c = mix(v_color.rgb * vec3(0.95, 0.55, 0.3), vec3(1.0, 0.78, 0.28), smoothstep(0.3, 0.85, heart));
                    c = mix(c, vec3(1.0, 0.95, 0.75), smoothstep(0.85, 1.25, heart));
                    color = vec4(c * a, a * 0.7); // (some of it added to what's there)
                    return;
                }
                vec2 p = v_from * 1.6 + v_more.x * vec2(17.0, 31.0);
                float n = 0.65 * noise(p + u_time * 0.12) + 0.35 * noise(p * 2.3 - u_time * 0.17),
                    soft = 1.0 - smoothstep(0.15, 1.0, l + 0.9 * (n - 0.45)),
                    a = min(1.0, v_color.a * soft * (0.55 + 0.9 * n));
                // (As much of the light there as it's light itself: dark smoke stays dark)
                vec3 c = v_color.rgb * (0.8 + 0.4 * n) * min(vec3(1.25), 2.0 * glowOn(vec3(0.5), v_at, vec3(0.0, 0.0, 1.0), v_more.y));
                color = vec4(min(c, vec3(1.0)) * a, a);
            }`,
        
        // A cell's column: a_v, a corner of the hex (from its middle), the part it's of (0 its
        // top, 1 a side's top, 2 a side's foot) and which side
        CELL_POINT = `
            layout(location=0) in vec4 a_v;
            layout(location=1) in vec4 i_at;     // its middle, its height (uncut), whether it's a cut face
            layout(location=2) in vec3 i_downA;  // how far down each of its sides goes (m)
            layout(location=3) in vec3 i_downB;
            uniform float u_grow;                // (its top drawn this much bigger, so no seams show)
            vec3 pointOf() {
                float cut = CUT, z = min(i_at.z, cut);
                int e = int(a_v.w);
                float down = min(e < 3 ? i_downA[e] : i_downB[e - 3], cut);
                if (a_v.z > 1.5) z = down < z - 0.005 ? down : z;
                return vec3(i_at.xy + a_v.xy * (a_v.z < 0.5 ? 1.0 + u_grow : 1.0), z);
            }`,
        CELL_VS = `#version 300 es
            precision highp float;
            ${CAMERA}
            ${CELL_POINT.replace('CUT', 'u_eye.z')}
            layout(location=4) in vec4 i_side;   // the color its sides are lit from; how light it is there, and whether it's out of sight (see darkByte)
            layout(location=5) in vec4 i_top;    // its top's; whether shadows fall on it
            layout(location=6) in vec4 i_line;   // its outline's
            layout(location=7) in uvec4 i_mask;  // the edges outlined, the ledges (covered by liquid: its edges highlighted, and shadowed), 1 if it has grid lines, 2 if it's covered by liquid and 4 << e if that runs on across edge e, (its shadow's strength)
            layout(location=8) in vec2 i_tile;   // where its tile is in the atlas (below 0: none)
            layout(location=9) in vec4 i_mark;   // its marks (highlights, clouds), as one color
            uniform vec2 u_normals[6];
            out vec3 v_at;
            out vec2 v_local;
            flat out vec4 v_side, v_top, v_line, v_mark;
            flat out vec2 v_normal, v_tile;
            flat out uvec4 v_mask;
            flat out float v_px, v_cut;
            uniform float u_px;                  // px a hex, at the focus
            void main() {
                vec3 p = pointOf();
                gl_Position = project(p);
                v_at = p;
                v_local = a_v.xy * (1.0 + u_grow);
                v_side = i_side; v_top = i_top; v_line = i_line; v_mark = i_mark; v_mask = i_mask; v_tile = i_tile;
                v_normal = a_v.z < 0.5 ? vec2(0.0) : u_normals[int(a_v.w)];
                v_px = u_px / gl_Position.w;
                v_cut = i_at.w > 0.5 || i_at.z > u_eye.z + 0.001 ? 1.0 : 0.0;
            }`,
        CELL_FS = `#version 300 es
            precision highp float;
            precision highp int;
            ${LIGHT}
            ${SHADE}
            ${GLOW_LIGHT}
            in vec3 v_at;
            in vec2 v_local;
            flat in vec4 v_side, v_top, v_line, v_mark;
            flat in vec2 v_normal, v_tile;
            flat in uvec4 v_mask;
            flat in float v_px, v_cut;
            uniform vec2 u_normals[6];
            uniform sampler2D u_atlas;
            uniform vec4 u_fog, u_grid, u_ledge;
            uniform vec2 u_tile;                 // a tile's size in the atlas, and how much smaller each way it's read
            uniform float u_dpr, u_sides;
            out vec4 color;
            void main() {
                vec3 c;
                if (v_normal != vec2(0.0)) {
                    c = sideOf(v_side.rgb, v_normal);
                    float lit = -dot(v_normal, u_facing);
                    if (u_sides > 0.0 && lit > 0.05) c = mix(c, u_shadow.rgb, u_shadow.a * shadowAt(v_at + vec3(v_normal * 0.02, 0.0), u_sides));
                } else {
                    c = v_top.rgb * mix(1.0, 0.4, v_cut);
                    if (v_tile.x >= 0.0) {
                        vec4 t = texture(u_atlas, v_tile + (v_local / float(${TILE_SPAN}) + 0.5) * u_tile.x);
                        c = c * (1.0 - t.a) + t.rgb;
                    }
                    // (Covered by liquid, already its color: lit along its edges, each up to
                    // where the next one's nearer, but not one it runs on across: there the next
                    // cell's goes on from it, round an outside corner (Maynard, 12-22: there was
                    // a gap); as RenderTerrain.drawSpill has it)
                    bool liquid = (v_mask.z & 2u) != 0u;
                    if (liquid && ${K.SPILL_EDGE.toFixed(4)} * v_px >= ${K.SPILL_EDGE_MIN_PX.toFixed(4)}) {
                        float near = 9.0;
                        uint edge = 0u;
                        for (int e = 0; e < 6; e++) {
                            float d = ${HEX_APOTHEM.toFixed(6)} - dot(v_local, u_normals[e]);
                            if (d < near && (v_mask.z & (4u << e)) == 0u) {
                                near = d;
                                edge = 1u << e;
                            }
                        }
                        float a = ${K.SPILL_SHADE.toFixed(4)} * clamp((${K.SPILL_EDGE.toFixed(4)} - near) * v_px * u_dpr + 0.5, 0.0, 1.0);
                        if ((v_mask.x & edge) != 0u) c = mix(c, vec3(1.0), a);
                        if ((v_mask.y & edge) != 0u) c = mix(c, vec3(0.0), a);
                    }
                    if (v_top.a > 0.5) c = mix(c, u_shadow.rgb, u_shadow.a * shadowAt(v_at, 0.05));
                    // Its lines, by how far in from each edge it is (px)
                    float line = 0.0, grid = 0.0, ledge = 0.0,
                        wide = max(1.0, v_px * 0.03), step_ = max(1.5, 0.05 * v_px) * 0.75;
                    for (int e = 0; e < 6; e++) {
                        float d = (${HEX_APOTHEM.toFixed(6)} - dot(v_local, u_normals[e])) * v_px;
                        if (!liquid && (v_mask.x & (1u << e)) != 0u) line = max(line, clamp((wide * 0.5 - abs(d - 1.0)) * u_dpr + 0.5, 0.0, 1.0));
                        if (!liquid && (v_mask.y & (1u << e)) != 0u) ledge = max(ledge, clamp((step_ - d) * u_dpr + 0.5, 0.0, 1.0));
                        grid = max(grid, clamp((0.5 - d) * u_dpr + 0.5, 0.0, 1.0));
                    }
                    if ((v_mask.z & 1u) != 0u) c = mix(c, u_grid.rgb, u_grid.a * grid);
                    c = mix(c, u_ledge.rgb, u_ledge.a * ledge);
                    c = mix(c, v_line.rgb, v_line.a * line);
                }
                // (How dark it is there, and whether it's out of sight: see darkByte)
                float dim = step(0.5, v_side.a), ambient = (v_side.a * 255.0 - 128.0 * dim) / 127.0;
                c = glowOn(c, v_at, v_normal != vec2(0.0) ? vec3(v_normal, 0.0) : vec3(0.0, 0.0, 1.0), ambient);
                if (v_normal == vec2(0.0)) c = mix(c, v_mark.rgb, v_mark.a);
                color = vec4(mix(c, u_fog.rgb, u_fog.a * dim), 1.0);
            }`,
        CELL_SHADOW_VS = `#version 300 es
            precision highp float;
            ${LIGHT}
            uniform float u_cut;
            ${CELL_POINT.replace('CUT', 'u_cut')}
            layout(location=7) in uvec4 i_mask;
            uniform vec2 u_level; // (only what casts shadows stronger than this, up to that, of 255)
            void main() {
                float strength = float(i_mask.w);
                gl_Position = strength <= u_level.x || strength > u_level.y ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(inLight(pointOf()), 1.0);
            }`,
        SHADOW_FS = `#version 300 es
            precision mediump float;
            void main() {}`,
        
        // A mesh (fixtures, ramps): its points
        MESH_VS = `#version 300 es
            precision highp float;
            ${CAMERA}
            layout(location=0) in vec3 a_at;
            layout(location=1) in vec4 a_normal; // the way out of its face (x, y; z 1: a top), and how light it is there (below 0: out of sight)
            layout(location=2) in vec4 a_color;
            layout(location=3) in vec4 a_mark;
            layout(location=4) in vec2 a_tile;   // where in the atlas (below 0: none)
            out vec3 v_at;
            out vec2 v_tile;
            flat out vec4 v_normal, v_color, v_mark;
            flat out float v_cut;
            void main() {
                vec3 p = vec3(a_at.xy, min(a_at.z, u_eye.z));
                gl_Position = project(p);
                v_at = p; v_normal = a_normal; v_color = a_color; v_mark = a_mark; v_tile = a_tile;
                v_cut = a_at.z > u_eye.z + 0.001 ? 1.0 : 0.0;
            }`,
        MESH_FS = `#version 300 es
            precision highp float;
            precision highp int;
            ${LIGHT}
            ${SHADE}
            ${GLOW_LIGHT}
            in vec3 v_at;
            in vec2 v_tile;
            flat in vec4 v_normal, v_color, v_mark;
            flat in float v_cut;
            uniform sampler2D u_atlas;
            uniform vec4 u_fog;
            uniform float u_sides;
            out vec4 color;
            void main() {
                vec4 c = v_color;
                if (v_normal.z > 0.5) {
                    c.rgb *= mix(1.0, 0.4, v_cut);
                    if (v_tile.x >= 0.0) {
                        vec4 t = texture(u_atlas, v_tile);
                        float a = t.a + c.a * (1.0 - t.a);
                        if (a < 0.004) discard;
                        c = vec4((t.rgb + c.rgb * c.a * (1.0 - t.a)) / a, a);
                    }
                    c.rgb = mix(c.rgb, u_shadow.rgb, u_shadow.a * shadowAt(v_at, 0.05));
                } else {
                    c.rgb = sideOf(c.rgb, v_normal.xy);
                    if (u_sides > 0.0 && -dot(v_normal.xy, u_facing) > 0.05) {
                        c.rgb = mix(c.rgb, u_shadow.rgb, u_shadow.a * shadowAt(v_at + vec3(v_normal.xy * 0.02, 0.0), u_sides));
                    }
                }
                c.rgb = glowOn(c.rgb, v_at, v_normal.z > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(v_normal.xy, 0.0), abs(v_normal.w));
                c.rgb = mix(c.rgb, v_mark.rgb, v_mark.a);
                c.rgb = mix(c.rgb, u_fog.rgb, u_fog.a * step(v_normal.w, 0.0));
                color = vec4(c.rgb * c.a, c.a);
            }`,
        MESH_SHADOW_VS = `#version 300 es
            precision highp float;
            ${LIGHT}
            uniform float u_cut;
            layout(location=0) in vec3 a_at;
            layout(location=5) in float a_strength;
            uniform vec2 u_level;
            void main() {
                float strength = floor(a_strength * 255.0 + 0.5);
                gl_Position = strength <= u_level.x || strength > u_level.y ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(inLight(vec3(a_at.xy, min(a_at.z, u_cut))), 1.0);
            }`,
        
        // Bubbles: each a point
        DOT_VS = `#version 300 es
            precision highp float;
            ${CAMERA}
            layout(location=0) in vec4 a_at;     // where, and how far across (world units)
            layout(location=1) in vec4 a_color;
            layout(location=2) in vec2 a_tile;   // where its middle is on its cell's tile, in the atlas
            uniform float u_px, u_dpr;
            out vec4 v_color;
            flat out vec3 v_tile;
            void main() {
                gl_Position = project(a_at.xyz);
                gl_PointSize = max(1.0, a_at.w * u_px * u_dpr / gl_Position.w);
                v_color = a_color;
                v_tile = vec3(a_tile, a_at.w);
            }`,
        DOT_FS = `#version 300 es
            precision highp float;
            in vec4 v_color;
            flat in vec3 v_tile;
            uniform sampler2D u_atlas;
            uniform vec2 u_tile;
            out vec4 color;
            void main() {
                // (Only on its liquid: where its cell's tile has some; all of the cell, with none)
                if (v_tile.x >= 0.0 && texture(u_atlas, v_tile.xy + (gl_PointCoord - 0.5) * v_tile.z * u_tile.x / float(${TILE_SPAN})).a < 0.05) discard;
                float d = length(gl_PointCoord - 0.5) * 2.0, a = v_color.a * (1.0 - smoothstep(0.8, 1.0, d));
                vec3 c = v_color.rgb * mix(1.0, 0.8, smoothstep(0.6, 0.8, d));
                color = vec4(c * a, a);
            }`,
        
        // Lines (what's on the ground outlined): each a quad along it, as wide on the screen as
        // RenderCells.itemLine says. One between two sides (their ways out given) shows only
        // where one's seen and the other isn't: the edge of a round thing, wherever it's seen
        // from.
        LINE_VS = `#version 300 es
            precision highp float;
            ${CAMERA}
            layout(location=0) in vec3 a_from;
            layout(location=1) in vec3 a_to;
            layout(location=2) in vec4 a_end;    // which end (0, 1), which side of it (-1, 1), how dim, whether it's between two sides
            layout(location=3) in vec4 a_color;
            layout(location=4) in vec4 a_sides;
            uniform vec2 u_view, u_line;         // the view's size, px; a line's width, of a hex, and its least, px
            uniform float u_px;
            uniform vec4 u_fog;
            flat out vec4 v_color;
            void main() {
                const float UP = 0.012;          // (a little nearer than what it's on)
                vec4 p = project(vec3(a_from.xy, min(a_from.z, u_eye.z) + UP)), q = project(vec3(a_to.xy, min(a_to.z, u_eye.z) + UP));
                vec2 way = (q.xy / q.w - p.xy / p.w) * u_view;
                float l = length(way);
                way = l > 0.0001 ? way / l : vec2(1.0, 0.0);
                vec4 at = a_end.x > 0.5 ? q : p;
                float wide = max(u_line.y, u_line.x * u_px / at.w);
                vec2 off = vec2(-way.y, way.x) * sign(a_end.y) + way * (a_end.x > 0.5 ? 1.0 : -1.0);
                gl_Position = vec4(at.xy + off * wide / u_view * at.w, at.zw);
                if (a_end.w > 0.5) {
                    vec2 eye = u_cam - a_from.xy;
                    if (dot(eye, a_sides.xy) * dot(eye, a_sides.zw) > 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                }
                v_color = vec4(mix(a_color.rgb, u_fog.rgb, u_fog.a * max(0.0, a_end.z)), a_color.a);
            }`,
        LINE_FS = `#version 300 es
            precision mediump float;
            flat in vec4 v_color;
            out vec4 color;
            void main() {color = vec4(v_color.rgb * v_color.a, v_color.a);}`,
        
        FLOATS = 10,           // of a cell: i_at, i_downA, i_downB
        CELL_BYTES = FLOATS * 4 + 16 + 8 + 4,
        MESH_BYTES = 12 + 4 + 4 + 4 + 8 + 4,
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
            cells, prisms (for the pointer), bars, flows, turning, zLow, zHigh, shown (how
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
            it.cell = compile(gl, CELL_VS, CELL_FS);
            it.cellShadow = compile(gl, CELL_SHADOW_VS, SHADOW_FS);
            it.mesh = compile(gl, MESH_VS, MESH_FS);
            it.meshShadow = compile(gl, MESH_SHADOW_VS, SHADOW_FS);
            it.dot = compile(gl, DOT_VS, DOT_FS);
            it.line = compile(gl, LINE_VS, LINE_FS);
            it.halo = compile(gl, HALO_VS, HALO_FS);
            it.puff = compile(gl, PUFF_VS, PUFF_FS);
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
        
        for (const [shape, from] of [[parts.meshShape, parts.meshBuffer], [parts.tokenShape, parts.tokenBuffer]]) {
            gl.bindVertexArray(shape);
            gl.bindBuffer(gl.ARRAY_BUFFER, from);
            attr(0, 3, gl.FLOAT, MESH_BYTES, 0);
            attr(1, 4, gl.BYTE, MESH_BYTES, 12, {normal});
            attr(2, 4, gl.UNSIGNED_BYTE, MESH_BYTES, 16, {normal});
            attr(3, 4, gl.UNSIGNED_BYTE, MESH_BYTES, 20, {normal});
            attr(4, 2, gl.FLOAT, MESH_BYTES, 24);
            attr(5, 1, gl.FLOAT, MESH_BYTES, 32);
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
    // How light it is where what's being added to the scene is, 0 to 1 (its map's: see build);
    // and out of sight (dim), where the fog's over it too, not as dark
    let ambient = 1;
    const lightAt = dim => dim ? (1 + ambient) / 2 : ambient,
        // Map m's (see GameMap.light), as dark as the darkness preference has it
        ambientOf = m => 1 - (1 - (m?.light ?? 1)) * cfg.DARKNESS / 100;
    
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
            i8[o + 15] = Math.max(1, Math.round(127 * lightAt(dim))) * (dim ? -1 : 1);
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
    // glow by turns); null in sight. (A cell's its own in every map: see World)
    const wavesSeen = {of:null, turns:new Map()};
    const waveSeen = (f, dim) => {
        const {turns} = wavesSeen, k = game.key(f.x, f.y);
        if (wavesSeen.of !== game) {
            wavesSeen.of = game;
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
            alpha = kind.shape === 'door' || game.fixtureBlocks(f.x, f.y) ? 1 : kind.harvest && !f.state?.grown ? 0.25 : 0.6,
            points = alpha < 1 ? clearPoints : solidPoints,
            strength = clamp((game.fixtureValue(f, 'coverage') ?? 100) / 100, 0, 1);
        let top = null;
        for (const [foot, h, color] of footprintsOf(f, kind)) {
            const k = h > 0 ? 1 - kind.taper : 1,
                // (What's flat a little up, so it's not in the ground)
                z1 = z0 + Math.max(h, 0.01),
                look = {dim, color:colorOf(color === 'edge' ? edge : fill, alpha), mark, strength:h > 0 ? strength : 0},
                way = Math.sign(foot.reduce((v, [ax, ay], i) => {
                    const [bx, by] = foot[(i + 1) % foot.length];
                    return v + ax * by - bx * ay;
                }, 0)) || 1,
                low = foot.map(([px, py]) => [cx + px, cy + py, z0]),
                // (The glow of a crack over it)
                high = foot.map(([px, py]) => [cx + px * k, cy + py * k, z1 + (color === 'edge' ? 0.01 : 0)]);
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
            out.prisms.push({x:f.x, y:f.y, foot:low.map(([px, py]) => [px, py]), z0, z1});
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
            const [r, g, b] = rgb(dataColor(glow.color, '--solid')), k = glow.strength;
            out.glows.push({x:cx, y:cy, z:top + GLOW_UP, radius:glow.radius, color:[r * k, g * k, b * k], restless:glow.restless, steady:glow.steady, wave:glow.wave, seen:glow.wave ? waveSeen(f, dim) : null, dim, seed:f.x * 1.7 + f.y * 2.9});
        }
        if (f.hp != null) out.bars.push({x:cx, y:cy, z:z0, hp:f.hp, of:kind.hp ?? f.hp, always:!!kind.spawner});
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
        if (f.hp != null) out.bars.push({x:wx + ox, y:wy + oy, z:(f.low + f.high) / 2 / STEPS, hp:f.hp, of:kind.hp ?? f.hp, always:false});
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
    // relief either way, over twice the camera's height (see View.scaleAt): [x0, y0, x1, y1]
    const viewRect = () => {
        const [x0, y0] = screenToWorld(0, 0, focusZ()), [x1, y1] = screenToWorld(V.W, V.H, focusZ()),
            m = (PERSPECTIVE.HOLE_DEPTH + 4) / (2 * PERSPECTIVE.CAMERA) + 1;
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
    
    // What lies flat on a cell's ground (lying), drawn on its tile (seen px a hex on the
    // board, so zoomed out it's the diamond for a heap); returns what stands up of
    // it, for addStands
    const drawLying = (lying, seen) => {
        const plan = K.planGround(lying, seen);
        K.drawGround(lying, plan);
        return plan.stands;
    };
    
    // (Where what's on a cell that's only there for its shadow puts what isn't drawn)
    const UNSEEN = {prisms:[], bars:[], flows:[], turning:[], glows:[], warm:[], winds:[]};
    
    // An item's light (glow: see items.json5), its own cell's middle at (x, y, z), from the
    // scene's, where it's so light anyway (light: see ambientOf): by day, it hardly shows.
    // Steady (a lantern's flame), so the board isn't drawn over and over for it, but one
    // that's burning low, which flickers (see Lamps.js)
    const glowAt = ({color, radius, strength, flickers = false}, light, x, y, z, dim = false) => ({
        x, y, z, radius, color:rgb(dataColor(color, '--solid')).slice(0, 3).map(v => v * strength * Math.min(1, 0.2 + 2.5 * (1 - light))), restless:false, flickers, steady:!flickers, dim, seed:0
    });
    
    /*  Lays the light the lava in the scene gives off (Maynard, 12-22; or any fluid with a
        glow: see items.json5) on a small picture, a pixel a cell, for the shaders (see
        GLOW_LIGHT: warmthAt), however much of it there is: warm, its cells ([{x, y, z,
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
            out = {prisms:[], bars:[], flows:[], turning:[], glows:[], warm:[], winds:[]},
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
                        light:ambientOf(map), plain, floor:dataColor(plain?.fillColor, '--bg'),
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
                {light, plain, floor, tinted:visited} = shared(map),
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
                m = kind === 'ground' && t?.top ? t.top / STEPS : 0,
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
            ambient = hot ? Math.max(light, spill.cover) : light;
            if (hot) out.warm.push({x:dx0, y:dy0, z:zTop, share:spill.cover, glow:hot});
            if (!unseen) for (const it of lying?.inventory.items ?? []) {
                const glow = game.itemGlow(it);
                if (glow) out.glows.push(glowAt(glow, light, cx, cy, zTop + GLOW_LYING, dim));
            }
            // (What's in the air over it: see layPuffs)
            // (Out of sight for that alone too: it's what's seen there)
            const gases = (dim && !game.isClouded(x, y)) || unseen ? null : game.gasAt(x, y);
            if (gases) {
                // (Over a chasm, about level with what's round it)
                const over = hole ? Math.max(zTop, ...pkg.hex.dirs.map(([ex, ey]) => surfaceZ(dx0 + ex, dy0 + ey))) - 0.5 : zTop;
                // (A fire's light: as the lava's, see layWarmth)
                for (const [id, n] of Object.entries(gases)) {
                    const {flame} = pkg.gases.get(id) ?? {};
                    if (flame && n >= FLAME.LEAST) out.warm.push({x:dx0, y:dy0, z:over + 0.4, share:Math.min(1, n / 100), glow:flame});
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
            let tile = [-1, -1], standing = [];
            if (lying && !ramp && !unseen) {
                layTile(tileFor('lies' + k, x, y, z, null, () => {standing = drawLying(lying, size);}), cx, cy, zTop + 0.01, dim, mark);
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
            fs[f + 3] = wall && !rowOfBridge ? 1 : 0;
            for (let e = 0; e < 6; e++) fs[f + 4 + e] = line[e];
            for (let i = 0; i < 3; i++) {
                b[o + 40 + i] = side[i];
                b[o + 44 + i] = top[i];
                b[o + 48 + i] = outline ? outline[i] : 0;
            }
            b[o + 43] = (dim ? 128 : 0) + Math.round(127 * lightAt(dim));
            b[o + 47] = wall || hot && full ? 0 : 255; // (no shadows on what gives off light)
            b[o + 51] = outline ? outline[3] * 255 : 0;
            b[o + 52] = edges;
            b[o + 53] = ledges;
            b[o + 54] = (grid && !dim && !wall && !hole ? 1 : 0) | (full ? 2 : 0) | runsOn << 2;
            b[o + 55] = Math.round(casts * 255);
            cellStrengths.add(b[o + 55]);
            fs[f + 14] = tile[0];
            fs[f + 15] = tile[1];
            // (A deck's, and an updraft's, where they hold you: see addDeck, addWind)
            for (let i = 0; i < 4; i++) b[o + 64 + i] = ramp || shown && type.lifts ? 0 : mark[i];
            zLow = Math.min(zLow, zTop, ...line);
            zHigh = Math.max(zHigh, zTop);
            if (!unseen && wall && t.hp < (solid?.hp ?? t.hp)) out.bars.push({x:cx, y:cy, z, hp:t.hp, of:solid.hp, always:false});
            if (!unseen && spill && !dim && BUBBLES.on) {
                const current = currents.get(k);
                if (current && (full || tile[0] >= 0)) {
                    out.flows.push({k, map, spill, current, cx, cy, z:zTop, tile:full ? null : tile});
                }
            }
            if (ramp) {
                // (What lies on a deck, on it)
                const [sx, sy] = pkg.hex.center(x, y),
                    on = lying && !unseen ? tileFor('deck' + k, x, y, V.standZ(x, y), null, () => {standing = drawLying(lying, size);}) : [-1, -1],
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
        ambient = 1;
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
        if (scene.game !== game || scene.turn !== game.turn) {
            // (On from the turn before: not a jump, as in glowsNow)
            const on = scene.game === game && scene.turn === game.turn - 1;
            Object.assign(scene, {game, turn:game.turn, turnAt:performance.now(), cloudsWere:on ? scene.clouds : null});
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
            const [r, g, b] = rgbaOf(spill.color).map(n => (255 + (n - 255) * BUBBLE.TINT) * (pkg.items.get(spill.main)?.glow ? 1 : ambientOf(map))),
                cell = pkg.hashString(String(k)) >>> 0,
                hash = (a, b2, c) => {
                    let n = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b2 + 0x632BE5AB, 0xC2B2AE35) ^ Math.imul(c, 0x27D4EB2F);
                    n = Math.imul(n ^ (n >>> 15), 0x2C1B3C6D);
                    n = Math.imul(n ^ (n >>> 12), 0x297A2D39);
                    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
                };
            for (let i = 0, n = flux >= BUBBLE.MORE_MM ? BUBBLE.MORE : BUBBLE.COUNT; i < n; i++) {
                const life = Math.min(BUBBLE.LIFE, BUBBLE.DRIFT / speed) * (0.75 + 0.5 * hash(cell, i, 1)),
                    p = now / 1000 / life + hash(cell, i, 2), round = Math.floor(p), phase = p - round,
                    a = 2 * Math.PI * hash(cell, i, 3 + 2 * round),
                    d = BUBBLE.SPREAD * Math.sqrt(hash(cell, i, 4 + 2 * round)),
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
    const madeFrom = (...more) => [
            game.world.version, game.world.remembered.size, game.gameMap.id, game.gameMap.seenCells.size, game.cellsInSight(),
            cfg.VISION.fog, cfg.DARKNESS, SHADOW.on, cam.size >= GRID_MIN_SIZE, cam.size < K.HEAP_MIN_SIZE, V.dpr, ...more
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
            light = ambientOf(game.gameMap);
        if (!S.it) {
            sayWhy('board-no-webgl');
            return NO_MARKS;
        }
        paint(now, {
            tokens, view:viewRect(), w:W, h:H, texels:Math.max(W, H) * V.dpr > 1600 ? 4096 : 2048,
            back:[...[0, 1, 2].map(i => light * (back[i] + (veil[i] - back[i]) * veil[3])), 1]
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
            shadow = rgb(SHADOW.color),
            tall = tokens.reduce((most, q) => Math.max(most, q.z + q.h), focus),
            zLow = Math.min(scene.zLow, focus) - 1, zHigh = Math.max(Math.min(Math.max(scene.zHigh, tall), cut), focus) + 1,
            // (How far from the camera the nearest and farthest are, of the focus's)
            near = Math.max(0.05, 1 - (Math.min(zHigh, cut) - focus) / h - 0.02), far = 1 - (zLow - focus) / h + 0.02,
            // What the shadows' picture covers: the view, and what falls on it from outside
            reach = SHADOW.length * (zHigh - zLow),
            lx = (view[0] + view[2]) / 2 - scene.x, ly = (view[1] + view[3]) / 2 - scene.y,
            mid = SHADOW.length * (zHigh + zLow) / 2,
            across = Math.max(view[2] - view[0], view[3] - view[1]) + reach + 1,
            set = ({program, at:u}, more) => {
                gl.useProgram(program);
                const all = {
                    u_cam:[cam.x - scene.x, cam.y - scene.y], u_shift:shift, u_size:[2 * cam.size / W, 2 * cam.size / H], u_eye:[h, focus, cut],
                    u_far:[(far + near) / (far - near), -2 * far * near / (far - near)],
                    u_light:[ux * SHADOW.length, uy * SHADOW.length, zLow, zHigh],
                    u_lit:[lx + ux * mid, ly + uy * mid, 2 / across, 2 / across],
                    u_shadow:SHADOW.on ? shadow : [0, 0, 0, 0], u_facing:[ux, uy], u_texels:texels, u_cut:cut,
                    u_grow:0.5 / (cam.size * HEX_RADIUS), u_px:cam.size, u_dpr:dpr,
                    // (How far above a side what shades it has to be, m: a couple of the
                    // picture's px along the light)
                    u_sides:cfg.SIDE_SHADOWS ? 0.1 + 2 * across / texels / SHADOW.length : 0,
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
            levels = SHADOW.on ? scene.levels ?? [] : [],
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
            set(it.dot);
            gl.bindVertexArray(parts.dotShape);
            gl.bindBuffer(gl.ARRAY_BUFFER, parts.dotBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, dotPoints.used(), gl.STREAM_DRAW);
            gl.depthMask(false);
            gl.drawArrays(gl.POINTS, 0, dotPoints.n);
            gl.depthMask(true);
        }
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
    
    // Bars across the middle of what's damaged in the scene (or always has one), how much it
    // has left, over it, on c
    const drawBars = c => {
        const cut = cutZ();
        for (const {x, y, z, hp, of, always} of scene.bars) {
            const zc = Math.min(z, cut), s = cam.size * scaleAt(zc);
            if (!(hp < of || always) || s < 22) continue;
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
            ctx.font = '14px ui-sans-serif, system-ui, sans-serif';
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
