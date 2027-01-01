/*  The WebGL board's shaders (GLSL: what RenderGL.js draws with), and the numbers it shares
    with them: pkg.renderShaders. */
(pkg => {
    'use strict';
    
    const K = pkg.renderKit,
        {HEX_APOTHEM, HEX_RADIUS} = K,
        
        // How much of the board a tile of the atlas covers, in hexes (see RenderGL's tileFor)
        TILE_SPAN = 1.24,
        // The most layers the shadows' picture has (see its shadowPicture)
        SHADOW_LEVELS = 6,
        // The most lights drawn at once (the nearest the middle of the view: see its glowsNow).
        // (Was 16: the undercroft has twenty-four altars lit, near together, 12-24)
        GLOWS_MOST = 40,
        
        HALF_SQRT3 = Math.sqrt(3) / 2, // (how far apart the rows of cells are)
        WARM_UP = 3,   // how far up (or down) from lava its light reaches, m
        CHURN = 0.55,  // how quick a flame's ragged edge is (see its FLAME)
        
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
            uniform vec2 u_facing;    // the way shadows fall, as long as how much what faces the light is lit (1 at the most)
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
            nothing stops their light (a wall's far side is lit as well, if it's near enough).
            
            Where the light of several falls together it's hardly brighter than the brightest's
            (Maynard, 1-1: lanterns next to each other washed out the board between them), as
            the rules have it (see Light.js): each color's is the fourth root of the sum of
            theirs, each to the fourth. So one's is as it is by itself, two alike are 1.2 times
            as bright as one, five 1.5. Their haze too (see RenderGL's hazeOf). */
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
            vec3 fourth(vec3 v) {
                v *= v;
                return v * v;
            }
            // Color c at p, facing the way n, where the light there is anyway is ambient (each
            // color's, 0 to 1: its map's, see RenderKit.lightOf), in that and theirs: they bring back what the dark
            // hides, and add their own color
            vec3 glowOn(vec3 c, vec3 p, vec3 n, vec3 ambient) {
                vec3 sum = fourth(warmthAt(p, n));
                for (int i = 0; i < u_glows; i++) {
                    vec3 d = u_glowAt[i].xyz - p;
                    float l = length(d), far = l / u_glowAt[i].w;
                    if (far >= 1.0) continue;
                    float a = (1.0 - far * far) * (1.0 - far * far) * (0.4 + 0.6 * max(0.0, dot(n, d) / max(l, 0.001)));
                    if (u_glowColor[i].a > 0.5) a *= restless(-d.xy, far);
                    sum += fourth(u_glowColor[i].rgb * a);
                }
                sum = sqrt(sqrt(sum));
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
                    float t = u_time * ${CHURN}, n = 0.6 * noise(q + t * vec2(0.9, 1.7)) + 0.4 * noise(q * 2.4 - t * vec2(2.1, 1.3)),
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
                vec3 c = v_color.rgb * (0.8 + 0.4 * n) * min(vec3(1.25), 2.0 * glowOn(vec3(0.5), v_at, vec3(0.0, 0.0, 1.0), vec3(v_more.y)));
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
            layout(location=4) in vec4 i_side;   // the color its sides are lit from
            layout(location=5) in vec4 i_top;    // its top's; whether shadows fall on it
            layout(location=6) in vec4 i_line;   // its outline's
            layout(location=7) in uvec4 i_mask;  // the edges outlined, the ledges (covered by liquid: its edges highlighted, and shadowed), 1 if it has grid lines, 2 if it's covered by liquid and 4 << e if that runs on across edge e, (its shadow's strength)
            layout(location=8) in vec2 i_tile;   // where its tile is in the atlas (below 0: none)
            layout(location=9) in vec4 i_mark;   // its marks (highlights, clouds), as one color
            layout(location=10) in vec4 i_light; // the light there is there, and whether it's out of sight (see RenderGL.layLight)
            layout(location=11) in uvec2 i_slide; // a slide's way down (an hour, 1 to 12; 0: none), and how strong its chevrons are, of 255; 13, an elevator's rings; 14, a plate's
            uniform vec2 u_normals[6];
            out vec3 v_at;
            out vec2 v_local;
            flat out vec4 v_side, v_top, v_line, v_mark, v_light;
            flat out vec2 v_normal, v_tile;
            flat out uvec4 v_mask;
            flat out vec3 v_slide;               // the way down (a unit long), and the chevrons' strength
            flat out float v_px, v_cut;
            uniform float u_px;                  // px a hex, at the focus
            void main() {
                vec3 p = pointOf();
                gl_Position = project(p);
                v_at = p;
                v_local = a_v.xy * (1.0 + u_grow);
                v_side = i_side; v_top = i_top; v_line = i_line; v_mark = i_mark; v_light = i_light; v_mask = i_mask; v_tile = i_tile;
                float a = (float(i_slide.x) * 30.0 - 90.0) * 0.0174532925;
                v_slide = vec3(i_slide.x == 13u ? vec2(0.0) : i_slide.x == 14u ? vec2(2.0) : vec2(cos(a), sin(a)), i_slide.x > 0u ? float(i_slide.y) / 255.0 : 0.0);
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
            flat in vec4 v_side, v_top, v_line, v_mark, v_light;
            flat in vec2 v_normal, v_tile;
            flat in uvec4 v_mask;
            flat in vec3 v_slide;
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
                    // (A slide's chevrons, pointing down it: bands of its color, lighter and
                    // darker, three a hex, joining up from one to the next)
                    // (An elevator's rings (Maynard, 12-31): a groove round it, just in from its edge,
                    // and another, near its middle)
                    if (v_slide.z > 0.0 && v_slide.x == 2.0) {
                        // (A pressure plate, a hex set in the floor: the gap round it, its far
                        // edge catching the light, and its top a little lighter)
                        float out_ = 0.0, soft = clamp(1.0 / (v_px * u_dpr), 0.004, 0.06);
                        for (int e = 0; e < 6; e++) out_ = max(out_, dot(v_local, u_normals[e]));
                        c *= 1.0 - 0.8 * (1.0 - smoothstep(0.018, 0.018 + soft, abs(out_ - 0.36)));
                        c = mix(c, c * 1.3 + 0.03, 1.0 - smoothstep(0.34 - soft, 0.34, out_));
                    } else if (v_slide.z > 0.0 && v_slide.xy == vec2(0.0)) {
                        float out_ = 0.0, soft = clamp(1.0 / (v_px * u_dpr), 0.004, 0.06);
                        for (int e = 0; e < 6; e++) out_ = max(out_, dot(v_local, u_normals[e]));
                        float groove = 0.0;
                        for (int i = 0; i < 2; i++) {
                            float at = i == 0 ? 0.4 : 0.2;
                            groove = max(groove, 1.0 - smoothstep(0.014, 0.014 + soft, abs(out_ - at)));
                        }
                        c *= 1.0 - v_slide.z * groove;
                    } else if (v_slide.z > 0.0) {
                        float down = dot(v_local, v_slide.xy), off = abs(dot(v_local, vec2(-v_slide.y, v_slide.x))),
                            at = fract((down + off * 0.7) * 3.0), soft = clamp(3.0 / (v_px * u_dpr), 0.01, 0.25),
                            band = smoothstep(0.0, soft, at) - smoothstep(0.5, 0.5 + soft, at);
                        c *= 1.0 + v_slide.z * (2.0 * band - 1.0);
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
                c = glowOn(c, v_at, v_normal != vec2(0.0) ? vec3(v_normal, 0.0) : vec3(0.0, 0.0, 1.0), v_light.rgb);
                if (v_normal == vec2(0.0)) c = mix(c, v_mark.rgb, v_mark.a);
                color = vec4(mix(c, u_fog.rgb, u_fog.a * v_light.a), 1.0);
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
            layout(location=1) in vec4 a_normal; // the way out of its face (x, y; z 1: a top)
            layout(location=2) in vec4 a_color;
            layout(location=3) in vec4 a_mark;
            layout(location=4) in vec2 a_tile;   // where in the atlas (below 0: none)
            layout(location=6) in vec4 a_light;  // the light there is there, and whether it's out of sight (see RenderGL.layLight)
            out vec3 v_at;
            out vec2 v_tile;
            flat out vec4 v_normal, v_color, v_mark, v_light;
            flat out float v_cut;
            void main() {
                vec3 p = vec3(a_at.xy, min(a_at.z, u_eye.z));
                gl_Position = project(p);
                v_at = p; v_normal = a_normal; v_color = a_color; v_mark = a_mark; v_light = a_light; v_tile = a_tile;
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
            flat in vec4 v_normal, v_color, v_mark, v_light;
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
                c.rgb = glowOn(c.rgb, v_at, v_normal.z > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(v_normal.xy, 0.0), v_light.rgb);
                c.rgb = mix(c.rgb, v_mark.rgb, v_mark.a);
                c.rgb = mix(c.rgb, u_fog.rgb, u_fog.a * v_light.a);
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
            layout(location=2) in vec2 a_tile;   // where its middle is on its cell's tile, in the atlas; -1, none; or (-2, how far popped)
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
                // (One that swells and pops: a dome, darker at its rim, a light on it, then a ring
                // going out and fading: see RenderAir.layBoils)
                if (v_tile.x < -1.5) {
                    float r = length(gl_PointCoord - 0.5) * 2.0, pop = v_tile.y, round = 1.0 - smoothstep(0.88, 1.0, r);
                    vec3 dome = v_color.rgb * mix(vec3(1.0), vec3(0.3, 0.55, 0.3), smoothstep(0.5, 1.0, r));
                    dome += 0.55 * (1.0 - smoothstep(0.04, 0.17, distance(gl_PointCoord, vec2(0.34, 0.32))));
                    float b = v_color.a * round * (pop > 0.0 ? (1.0 - pop) * smoothstep(0.5 + 0.3 * pop, 0.75 + 0.2 * pop, r) : mix(0.75, 1.0, r));
                    color = vec4(min(dome, 1.0) * b, b);
                    return;
                }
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
            void main() {color = vec4(v_color.rgb * v_color.a, v_color.a);}`;
    
    pkg.renderShaders = {
        TILE_SPAN, SHADOW_LEVELS, GLOWS_MOST,
        // Each program's: [its vertices', its fragments']
        PROGRAMS:{
            cell:[CELL_VS, CELL_FS], cellShadow:[CELL_SHADOW_VS, SHADOW_FS], mesh:[MESH_VS, MESH_FS], meshShadow:[MESH_SHADOW_VS, SHADOW_FS],
            dot:[DOT_VS, DOT_FS], line:[LINE_VS, LINE_FS], halo:[HALO_VS, HALO_FS], puff:[PUFF_VS, PUFF_FS]
        }
    };
})(hc);
