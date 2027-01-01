"""Makes data/gamemap/town.json5: the town, laid out by hand (the "layout" tile generator),
from shapes worked out here.

    The map is round, the mountains all round its edge, going in and out (ground nothing
    breaks or climbs, at least 3 m above what's next to them, rising into the range and
    rolling up and down along it), with ridges jutting in, and the ground rising gently
    from the river to them (stepping down to its water at its banks), rolling a little,
    steepening into granite boulders at their feet, with cliffs (a curve of them round
    the town's south edge, the forest rising behind it, and a few in the forest, some
    running up to the rock) making tiers of it. The river comes down a canyon in the
    mountains in the north, winds through the middle of the map, deep in its channel,
    into a lake in the east (irregular, about 350 cells, deep but by its shores, an
    island in it, 11 cells, 4 or 5 out, a wooden bridge to it), and out of it, winding,
    as deep, to pour into a chasm against the mountains in the south-east. The town is
    beside it, with a bridge across, two more in the forest in the north and one in the
    south: its square, with the general store beside it (where you start), and its
    buildings (a smithy, a shrine and houses), their doors toward the square; dirt paths
    join them, the bridges, the island and the cave mouth in the mountains near where the
    river comes down (winding to it through the forest). A brook forks off the river in
    its canyon and winds down to the cave mouth. A creeper fissure in the cove in front of
    the cave mouth spawns creepers, which keep near it (it isn't safe from enemies any
    more). A stone bridge crosses the canyon, high over
    where the river starts, and a trail winds up to it on either side, from the cave
    mouth's cove and from the forest, rising evenly (no climbing). Forest covers the
    ground away from the town, part way up the mountains: thinner, with dense clumps and
    a few small clearings.

Maynard's edits to the file it made (EDITS: the cave mouth higher up, with a path to it,
paths straightened and one added, trees thinned) are laid over its rows, so it makes the
file as he left it; those that no longer fit (on the water, or paths that have moved) are
left out, and it says which.

The shapes added since (the lake, the mountains' heights, the forest's clumps) use their
own noise (hnoise), so they don't change the noise the rest is made from.

Rows are offset rows of pointy-top hexes, odd rows indented (see
js/hc/model/map/tile/LayoutTileGenerator.js); how high each cell is goes in the layout's
heights (a digit a cell). It comes out the same each time (its noise is seeded), so a
change to a shape here changes only what it touches; or the file can be edited by hand.
Prints the rows, to look at.

Run: python3 tools/town.py data/gamemap/town.json5"""
import heapq
import json
import math
import random
import sys

W, H = 98, 116                  # columns, rows
SQ = math.sqrt(3) / 2
CENTER = (49.0, 50.5)
RADIUS = 44.0                   # to the mountains' foot, about (world units: a cell is 1 across)
STEP = 0.3                      # a heights digit (meters)
STAIR_STEPS = 8                 # the stair down to the undercroft's steps, STEP each (Maynard, 12-20: about 2.5 m)
HEIGHT_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
rng = random.Random(20261210)
TREE_CHANCE = {'T': 40, 'f': 20, 'G': 30, 't': 10}   # the chance of a tree, by character (%)
TREE_CHANCE_BEFORE = {'T': 50, 'G': 30, 't': 10}      # (before the forest was thinned, 12-11)
MOUNTAIN_FLOOR = 3.0            # the lowest a mountain's foot is (meters, the cave mouth's floor at 0)
JAG = 4.5                       # how far the mountains' edge goes in and out (world units, about)


# Maynard's edits to the file it made (12-11), laid over its rows: (row, column, character)
# for each cell, in groups. Keep them when the shapes change; drop one that no longer fits
# (main says which). (His paths through the forest, straightened, and a few trees thinned,
# went with the lake, 12-11: the paths had moved, or the water's there.)
EDITS = [
    ('The cave mouth, moved up into the mountains, and a path winding up to it through the rock', [
        (3, 55, '='), (4, 55, ','), (4, 56, ','), (5, 53, ','), (5, 54, ','), (5, 56, ','), (5, 57, ','), (5, 58, ','),
        (6, 53, ','), (6, 59, ','), (7, 53, ','), (7, 55, 'g'), (7, 59, ','), (8, 54, ','), (8, 60, ','), (9, 58, ','),
        (9, 59, ','), (12, 53, 'G')
    ]),
    ('A path south-east from the town, the trees beside it thinned', [
        (71, 58, ','), (71, 59, ','), (72, 60, ','), (72, 61, ','), (73, 60, 't'), (73, 61, ','), (74, 61, 't'), (74, 62, ','),
        (74, 63, ','), (74, 64, ','), (75, 61, 't'), (75, 62, 't'), (75, 64, ','), (75, 65, 't'), (76, 65, ','), (76, 66, 't'),
        (76, 67, 't'), (77, 64, 't'), (77, 65, ','), (77, 66, ','), (77, 67, ','), (78, 67, 't'),
        (78, 68, ','), (79, 67, 't'), (79, 68, ','), (79, 69, ','), (80, 67, 't'), (80, 68, 't'), (80, 70, ','), (81, 67, 't'),
        (81, 70, ','), (81, 71, ','), (81, 72, ','), (82, 71, 't'), (82, 72, 't'), (82, 73, ','), (83, 73, ','), (83, 74, ','),
        (83, 75, ','), (84, 75, 't'), (84, 76, 't'), (85, 76, 't')
    ]),
    ('Trees thinned to meadow', [
        (49, 29, 't'), (49, 63, 't'), (50, 30, 't'), (50, 64, 't'), (51, 64, 't'), (52, 64, 't'), (56, 28, 't'),
        (57, 28, 't'), (59, 63, 't'), (69, 30, 't'), (71, 31, 't'), (77, 55, 't'), (77, 56, 't')
    ]),
    ('The square\'s west edge, cut back (12-24)', [(69, 40, '.'), (70, 41, '.'), (71, 41, '.')])
]
CUT_CELLS = {(69, 40), (70, 41), (71, 41)}   # (path he's taken away: the only edits that go over one)
EDIT_CELLS = {(r, c) for _, group in EDITS for r, c, ch in group if ch == ','}   # (the paths Maynard laid)


def world(r, c):
    return c + 0.5 * (r & 1), r * SQ


def neighbors(r, c):
    odd = r & 1
    for dr, dc in [(0, -1), (0, 1), (-1, -1 + odd), (-1, odd), (1, -1 + odd), (1, odd)]:
        if 0 <= r + dr < H and 0 <= c + dc < W:
            yield r + dr, c + dc


def to_axial(r, c):
    return c - (r - (r & 1)) // 2, r


def from_axial(q, r):
    return r, q + (r - (r & 1)) // 2


def gstep(k, d):
    """The cell next to (row, column) k the game's way d (see GDIRS)."""
    q, r = to_axial(*k)
    dq, dr = GDIRS[d % 6]
    return from_axial(q + dq, r + dr)


def hex_line(a, b):
    """The cells from (row, column) a to b, in a line, each next to the one before."""
    (q0, r0), (q1, r1) = to_axial(*a), to_axial(*b)
    n = max(abs(q1 - q0), abs(r1 - r0), abs((q1 + r1) - (q0 + r0)))
    out = []
    for i in range(n + 1):
        t = i / n if n else 0
        q, r = q0 + (q1 - q0) * t + 1e-6, r0 + (r1 - r0) * t + 2e-6
        s = -q - r
        rq, rr, rs = round(q), round(r), round(s)
        dq, dr, ds = abs(rq - q), abs(rr - r), abs(rs - s)
        if dq > dr and dq > ds:
            rq = -rr - rs
        elif dr > ds:
            rr = -rq - rs
        out.append(from_axial(rq, rr))
    return out


AXES = [(1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)]  # (axial q, r): e, se, sw, w, nw, ne


# ---- Smooth value noise ----
LATTICE = {}


def noise(x, y, scale, salt=0):
    def at(i, j):
        k = (i, j, salt)
        if k not in LATTICE:
            LATTICE[k] = rng.uniform(-1, 1)
        return LATTICE[k]
    x, y = x / scale, y / scale
    i, j = math.floor(x), math.floor(y)
    fx, fy = x - i, y - j
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx
    b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx
    return a + (b - a) * sy


def ring_noise(angle, salt, waves=5):
    """Noise round a circle: about -1 to 1, the same at angle and angle + 2 pi."""
    return noise(math.cos(angle) * waves + 50, math.sin(angle) * waves + 50, 1.0, salt)


# Noise for the shapes added since (the lake, the mountains' heights, the trees' clumps):
# each lattice point's value from its own position, so they don't change what noise() gives
# (whose values come in the order they're first asked for: the shapes before them are as
# they were)
HLATTICE = {}


def hnoise(x, y, scale, salt=0):
    def at(i, j):
        k = (i, j, salt)
        if k not in HLATTICE:
            HLATTICE[k] = random.Random('%d,%d,%d' % k).uniform(-1, 1)
        return HLATTICE[k]
    x, y = x / scale, y / scale
    i, j = math.floor(x), math.floor(y)
    fx, fy = x - i, y - j
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx
    b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx
    return a + (b - a) * sy


def hring(angle, salt, waves):
    return hnoise(math.cos(angle) * waves + 50, math.sin(angle) * waves + 50, 1.0, salt)


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def polar(x, y):
    dx, dy = x - CENTER[0], y - CENTER[1]
    return math.hypot(dx, dy), math.atan2(dy, dx)


def at_angle(angle, d):
    return CENTER[0] + math.cos(angle) * d, CENTER[1] + math.sin(angle) * d


def rim(angle):
    """How far the mountains' walls are from the middle, that way."""
    return RADIUS - 2.5 * ring_noise(angle, 1, 4) - 1.2 * ring_noise(angle, 2, 9)


# ---- The shapes ----
SOURCE_ANGLE = math.radians(-112)   # where the river comes down (north, a little west)
CHASM_ANGLE = math.radians(38)      # where it pours into the chasm (south-east)
CAVE_ANGLE = math.radians(-82)      # the cave mouth (north, east of the river)
TOWN = (CENTER[0] - 3, CENTER[1] + 0.5)   # the town's middle
TOWN_RADIUS = 13.5
RIDGES = [  # (angle, how far in, how wide at its foot, how high)
    (math.radians(-40), 17, 4.0, 3.5), (math.radians(5), 12, 3.5, 2.5), (math.radians(78), 19, 4.5, 4.0),
    (math.radians(125), 14, 3.5, 3.0), (math.radians(165), 18, 4.0, 3.5), (math.radians(-150), 13, 3.0, 2.5)
]


LAKE_CENTER = (CENTER[0] + 24, CENTER[1] - 5)   # the lake, in the east
LAKE_CELLS = 355                    # about how many cells it covers, its island's too
H_LAKE = -0.9                       # how high its cells are (meters, before the shift)


def lake_reach(angle, size):
    """How far the lake's shore is from its middle, that way: irregular."""
    return size * (1 + 0.24 * hring(angle, 61, 2.5) + 0.12 * hring(angle, 62, 6))


def lake_edge(x, y, size=None):
    """How far (x, y) is out past the lake's shore (less than 0 in it)."""
    dx, dy = x - LAKE_CENTER[0], y - LAKE_CENTER[1]
    return math.hypot(dx, dy) - lake_reach(math.atan2(dy, dx), LAKE_SIZE if size is None else size)


def lake_size():
    """The lake's size (its mean radius, about) for LAKE_CELLS cells."""
    def count(size):
        return sum(1 for r in range(H) for c in range(W) if lake_edge(*world(r, c), size) < 0)
    lo, hi = 4.0, 20.0
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if count(mid) < LAKE_CELLS else (lo, mid)
    return lo


def river_line():
    """The river's line, [(x, y)], from the notch to the chasm: winding, through the town."""
    s = at_angle(SOURCE_ANGLE, rim(SOURCE_ANGLE) + 3)
    e = at_angle(CHASM_ANGLE, rim(CHASM_ANGLE) - 3)
    keys = [s, at_angle(SOURCE_ANGLE, rim(SOURCE_ANGLE) - 9)] + \
        [(CENTER[0] + dx, CENTER[1] + dy) for dx, dy in [(-13, -21), (-3, -17), (4, -11), (-8, -5), (-3, 4), (8, 0), (15, -2)]] + \
        [LAKE_CENTER, (LAKE_CENTER[0] + 3, LAKE_CENTER[1] + 10)] + \
        [(CENTER[0] + dx, CENTER[1] + dy) for dx, dy in [(24.5, 9.5), (29.5, 13), (26.5, 17.5), (30.5, 20.5)]] + [e]
    # (A smooth curve through them, a little wavier between)
    pts = []
    for i in range(len(keys) - 1):
        p0, p1 = keys[max(0, i - 1)], keys[i]
        p2, p3 = keys[i + 1], keys[min(len(keys) - 1, i + 2)]
        for k in range(20):
            t = k / 20
            t2, t3 = t * t, t * t * t
            pts.append(tuple(0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 +
                                    (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in range(2)))
    pts.append(e)
    out = [pts[0]]
    for p in pts[1:]:
        while math.dist(out[-1], p) > 0.4:
            q = out[-1]
            d = math.dist(q, p)
            out.append((q[0] + (p[0] - q[0]) * 0.4 / d, q[1] + (p[1] - q[1]) * 0.4 / d))
    return out


RIVER = river_line()
LENGTHS = [0.0]
for i in range(1, len(RIVER)):
    LENGTHS.append(LENGTHS[-1] + math.dist(RIVER[i - 1], RIVER[i]))
RIVER_LEN = LENGTHS[-1]
LAKE_SIZE = None   # (set in main: lake_size)


def river_near(x, y):
    """(distance to the river's line, how far along it the nearest point is)."""
    best = (1e9, 0.0)
    for i in range(0, len(RIVER), 2):
        d = math.dist((x, y), RIVER[i])
        if d < best[0]:
            best = (d, LENGTHS[i])
    return best


MOUNTAIN_RUN = 15.0   # how far along it the river comes down the mountains
BANK_OVER = 0.1       # how much higher than the river a cell beside it is, at least (its water stands lower)
DOORS = 'AEDYWV'      # a door's character, by which way it faces (the game's order, GDIRS: ne, e, se, sw, w, nw)
GDIRS = [(1, -1), (1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1)]   # the game's ways, hc.hex.dirs (axial q, r)
# Wormwood, along the road south-east to the chasm (Maynard, 12-23): (row, column)
WORMWOOD = [(71, 60), (73, 60), (75, 65), (76, 64), (78, 69), (80, 69), (81, 73), (82, 72)]
APOTHECARY = 3        # which of the houses is it (see main): the one north-east of the store
LEATHER = 2           # ...and the leather shop: the one north-west of the smithy (Maynard, 12-24)
# The signpost at the edge of the square, by the bridge (Maynard, 12-24): (row, column), and its signs
SIGNPOST = (65, 43)
SIGNS = [{'text': 'cave', 'orientation': 'nw', 'color': '#a77', 'height': 1.9},
         {'text': 'undercroft', 'orientation': 'ne', 'color': '#a7a', 'height': 2.2},
         {'text': 'lake', 'orientation': 'e', 'color': '#77a', 'height': 1.9}]
SQUARE_RADIUS = 3.2   # the town square's size (world units, about)
CAVE_PATH_BENDS = [(0.3, 3.5), (0.62, -3.5)]   # the points the path to the cave mouth goes by: how far along, how far to one side
PATH_WANDER = 6.0     # how much dearer a path's step out of the town can be, by where it is (so paths wind)
BROOK_T = 5.5         # how far down the river the brook forks off it
BROOK_FALL = 0.7      # how much its bed falls to its drain (meters)
BROOK_WIND, BROOK_BENDS = 1.8, 3   # how far it winds from a straight line, and how many times
BROOK_BED = 0.9      # how far its bed's below the river's banks where it forks, at its head
FISSURE_AT = (5, 3)   # about where the creeper fissure is, from the cave mouth (rows down, columns east)
FISSURE_CLEAR = 25    # how near where you start the others may be, at least (hexes)
FISSURE_BY_CHASM = 4  # how far from the chasm's brink nearest where you start, toward there, one is
FISSURE_PAST_LAKE = 4 # how far east of the lake's east shore one is
BROOK_HEAD = 5        # its head: cut from so far along it (hexes) up to the river (see main)
BROOK_UNDER = 0.6     # how far under its banks its water stands at most (where its head meets the river)
EDGE_CUT, MIDDLE_CUT, BROOK_CUT = 0.8, 2.3, 0.4   # how deep the river's edges and middle are cut, and the brook (see the legend)

# The canyon the river comes down (Maynard, 12-11): a stone bridge across it, 5 long, along
# row 8, high over where the river starts, its landings on either side as high as the rock
# rim; and a trail up to each landing, by (row, column), switchbacks from its foot (in the
# cove in front of the cave mouth, and in the forest west of the canyon), each long leg
# bending a row or a column aside and back (Maynard, 12-11: they ran straight for 7 to 11
# hexes), away from the legs beside it
CANYON_BRIDGE = [(8, c) for c in range(30, 35)]
CANYON_LANDINGS = [(8, 29), (8, 35)]
CANYON_HIGH = 9.0                     # the landings' height (meters, the cave mouth's floor at 0)
TRAILS = [
    ('east, from the cove', [(8, 53), (8, 51), (9, 49), (9, 48), (8, 46), (6, 46), (6, 51), (4, 51), (3, 49), (3, 46),
                             (4, 44), (5, 42), (6, 40), (8, 38), (8, 35)]),
    ('west, from the forest', [(29, 22), (27, 23), (25, 22), (23, 21), (23, 23), (22, 25), (23, 27), (23, 29), (19, 29),
                               (19, 27), (20, 25), (19, 23), (19, 22), (15, 22), (15, 26), (12, 28), (8, 29)])
]


LAKE_IN, LAKE_OUT = None, None   # how far along the river it goes into the lake, and out (see main)


def bank_near(x, y):
    """How high the river's banks are near (x, y): the nearest stretch's, blended with
    those nearly as near, so the ground doesn't step where another stretch is nearest."""
    ds = [(math.dist((x, y), RIVER[i]), LENGTHS[i]) for i in range(0, len(RIVER), 2)]
    least = min(d for d, _ in ds)
    ws = [(math.exp(-(d - least) / 0.8), t) for d, t in ds if d - least < 8]
    return sum(w * bank(t) for w, t in ws) / sum(w for w, _ in ws)


# Cliffs (Maynard, 12-11): (the cliff's line, [(x, y)...], how high, a point on the side
# it's raised): the ground past the line raised that much, a sharp step at it, fading over
# CLIFF_FADE past its ends (where a piece walks round it), by water, and up into the rock
# at the mountains' feet. The town's, curving round its south edge, the forest rising
# behind it; and smaller ones in the forest, some running up to the rock.
def arc(cx, cy, radius, a0, a1, n=12):
    return [(cx + radius * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + radius * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


CLIFF_FADE = 8.0
CLIFF_REACH = (10.0, 20.0)   # how far behind a cliff the ground's raised, then less till none
CLIFFS = [
    (arc(46.0, 51.0, 16.5, 62, 152), 3.0, (46.0, 80.0)),        # the town's, round its south edge
    ([(13, 34), (19, 42), (19, 50), (14, 59)], 2.0, (5.0, 47.0)),   # in the west
    ([(63, 25), (69, 21), (76, 22)], 2.0, (70.0, 10.0)),          # in the north-east
    ([(24, 70), (30, 77), (39, 81)], 2.5, (22.0, 85.0))            # in the south-west
]


def cliff_rise(x, y):
    """How much higher the cliffs make the ground at (x, y) (see CLIFFS)."""
    out = 0.0
    for line, height, toward in CLIFFS:
        best = None
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            d, t = seg(x, y, (ax, ay), (bx, by))
            if best is None or d < best[0]:
                best = (d, t, (ax, ay), (bx, by))
        _, t, (ax, ay), (bx, by) = best
        sx, sy = bx - ax, by - ay
        px, py = ax + sx * t, ay + sy * t
        side = sx * (y - py) - sy * (x - px)
        want = sx * (toward[1] - py) - sy * (toward[0] - px)
        # (Past an end: how far past)
        past = 0.0
        if (ax, ay) == line[0] and t == 0:
            past = math.dist((x, y), line[0])
        elif (bx, by) == line[-1] and t == 1:
            past = math.dist((x, y), line[-1])
        across = math.copysign(math.hypot(x - px, y - py), side * want) + 0.7 * hnoise(x, y, 2.5, 131)
        # (A sharp step along it; past its ends, a slope across, gentler the further past)
        # (and so far behind it, where the ground's rising to the mountains anyway)
        width = 0.2 + 1.5 * past
        out += height * (1 - smooth(past / CLIFF_FADE)) * smooth(across / width + 0.5) * \
            (1 - smooth((across - CLIFF_REACH[0]) / (CLIFF_REACH[1] - CLIFF_REACH[0])))
    return out


def bank(t):
    """How high the river's banks are, t along it (meters, before the shift: see main)."""
    if t < MOUNTAIN_RUN:
        return 1.2 + (MOUNTAIN_RUN - t) * 0.38          # rapids, down from the notch
    if t < LAKE_IN:
        return 1.2 + (H_LAKE + 0.3 - 1.2) * (t - MOUNTAIN_RUN) / (LAKE_IN - MOUNTAIN_RUN)   # gently, through the middle
    if t <= LAKE_OUT:
        return H_LAKE                                    # the lake
    u = (t - LAKE_OUT) / (RIVER_LEN - LAKE_OUT)
    if u < 0.7:
        return H_LAKE - 1.0 * u / 0.7                    # out of it, gently at first, winding
    return H_LAKE - 1.0 - 1.7 * (u - 0.7) / 0.3          # then faster, to the chasm


def ridge_at(x, y):
    """(how much higher a ridge makes the ground, whether it's a ridge's rocky spine)."""
    rise, spine = 0.0, False
    d, a = polar(x, y)
    for angle, length, width, height in RIDGES:
        foot = rim(angle)
        bx, by = at_angle(angle, foot)
        ux, uy = -math.cos(angle), -math.sin(angle)          # inward
        along = (x - bx) * ux + (y - by) * uy
        across = abs(-(x - bx) * uy + (y - by) * ux)
        if along < -2 or along > length:
            continue
        bend = 1.5 * noise(along, angle * 10, 5, 31)
        across = abs(across - bend)
        w = width * (1 - 0.8 * max(0, along) / length) + 0.6
        if across < w:
            f = 1 - max(0, along) / length
            rise = max(rise, height * f * (1 - (across / w) ** 2))
            if across < 0.9 + 0.6 * (1 - max(0, along) / length) and along < 0.8 * length:
                spine = True
    return rise, spine


def main(out):
    global LAKE_SIZE, LAKE_IN, LAKE_OUT
    LAKE_SIZE = lake_size()
    inside = [i for i, p in enumerate(RIVER) if lake_edge(*p) < 0]
    LAKE_IN, LAKE_OUT = LENGTHS[inside[0]], LENGTHS[inside[-1]]
    cells = {}
    mouth_q, mouth_r = None, None
    # The cave mouth: two cells along a row, at the mountains' foot, its face south
    cx, cy = at_angle(CAVE_ANGLE, rim(CAVE_ANGLE) + 0.2)
    mr = round(cy / SQ)
    mc = round(cx - 0.5 * (mr & 1))
    mouth = [(mr, mc), (mr, mc + 1)]
    front = [(mr + 1, c) for c in range(mc - 1, mc + 3)]
    fx, fy = world(mr + 1, mc + 1)

    for r in range(H):
        for c in range(W):
            x, y = world(r, c)
            d, a = polar(x, y)
            dr, t = river_near(x, y)
            rd = rim(a)
            cell = {'x': x, 'y': y, 'd': d, 'dr': dr, 't': t}
            ridge, spine = ridge_at(x, y)
            # (The lake: no ridge in it, or right by it)
            shore = lake_edge(x, y)
            if shore < 3:
                ridge, spine = 0.0, False
            # (The mountains' edge, and the rock at their feet, in and out: lobes of rock
            # into the forest and inlets of forest into the rock, not a ring; not into the
            # lake, or by it)
            rd += JAG * (hnoise(x, y, 7, 101) + 0.45 * hnoise(x, y, 3, 102)) * smooth((shore - 2) / 4)
            # (Near the river where it comes down, and the cave, the mountains open)
            notch = t < MOUNTAIN_RUN + 2 and dr < 2.0 + 0.5 * (MOUNTAIN_RUN - t) / MOUNTAIN_RUN
            cave = math.dist((x, y), (fx, fy))
            wall = d > rd and not notch
            # The ground: the river's bank, rising away from it and rolling, steepening at
            # the mountains' foot, the ridges higher
            foot = smooth((d - (rd - 11)) / 11)
            open_ = smooth((dr - 2.5) / 6) * smooth((cave - 3) / 7)
            bk = bank_near(x, y)
            cell['bk'] = bk
            # (The cliffs: not by the water, nor up into the rock)
            lift = cliff_rise(x, y) * smooth((dr - 3) / 3) * smooth((shore - 3) / 3) * (1 - smooth((foot - 0.3) / 0.4))
            h = (bk + 0.1 + 0.3 * smooth((dr - 1.45) / 4) + max(0, 0.06 * max(0, dr - 1.5) + 0.9 * noise(x, y, 9, 3) * min(1, dr / 6))
                 + 7.0 * foot ** 1.6 * open_
                 + ridge * open_ + lift)
            cell.update(h=h, wall=wall or (spine and open_ > 0.5),
                        rock=foot > 0.45 or ridge > 0.9, slope_trees=foot < 0.8 and ridge < 2.0)
            # The river: three across, its middle deep; and the lake it runs through
            cell['lake'] = shore < 0 and not cell['wall']
            cell['river'] = (dr < 1.45 and not (wall and not notch)) or cell['lake']
            cell['middle'] = dr < 0.55 and not cell['lake']
            cells[(r, c)] = cell

    # The cove in front of the cave mouth: level with its floor, a few cells round
    mouth_h = None
    for (r, c), v in cells.items():
        k = math.dist((v['x'], v['y']), (fx, fy))
        if k < 4.5 and not v['river']:
            v['wall'] = False
            v['cove'] = True
    for k in mouth:
        cells[k]['wall'] = True
        cells[k]['mouth'] = True
    for r, c in [(mr, mc - 1), (mr, mc + 2), (mr - 1, mc - 1), (mr - 1, mc), (mr - 1, mc + 1), (mr - 1, mc + 2)]:
        cells[(r, c)]['wall'] = True
        cells[(r, c)].pop('cove', None)
    # (How high the cove is: as high as the ground in front of the mouth would be, from
    # the river's bank where the brook leaves it, a little lower)
    cove_h = min(cells[k]['h'] for k in front)

    # The chasm: large and jagged, against the mountains where the river ends
    ex, ey = at_angle(CHASM_ANGLE, rim(CHASM_ANGLE) + 1)
    for v in cells.values():
        k = math.dist((v['x'], v['y']), (ex, ey))
        jag = 6.0 + 2.5 * noise(v['x'], v['y'], 2.0, 41) + 1.0 * noise(v['x'], v['y'], 0.9, 42)
        if k < jag and (v['d'] < rim(math.atan2(v['y'] - CENTER[1], v['x'] - CENTER[0])) + 2.5):
            v['chasm'] = True
            v['river'] = False
            v['wall'] = False

    # The river's own heights: its bank as it falls, the same across it; the ground by it
    # higher than every river cell it's next to, so what comes down the rapids stays in
    for v in cells.values():
        if v['river']:
            v['h'] = H_LAKE if v['lake'] else bank(v['t'])
        if v.get('cove'):
            v['h'] = cove_h
    for k, v in cells.items():
        if v['river']:
            for n in neighbors(*k):
                w = cells[n]
                if not (w['river'] or w['wall'] or w.get('chasm')):
                    w['h'] = max(w['h'], v['h'] + BANK_OVER)

    # The lake's shores rising from it, so it's in a hollow
    near = {k: 0 for k, v in cells.items() if v['lake']}
    queue = list(near)
    for k in queue:
        if near[k] < 6:
            for n in neighbors(*k):
                if n in cells and n not in near:
                    near[n] = near[k] + 1
                    queue.append(n)
    for k, d in near.items():
        v = cells[k]
        if d and not (v['river'] or v['wall'] or v.get('chasm')):
            v['h'] = max(v['h'], H_LAKE + BANK_OVER + 0.15 * (d - 1))

    # The island: 11 cells, 4 or 5 out from the shore, a wooden bridge to it from the side
    # nearest the town
    in_from = {k: 1 for k, v in cells.items() if v['lake'] and any(not cells[n]['lake'] for n in neighbors(*k))}
    queue = list(in_from)
    for k in queue:
        for n in neighbors(*k):
            if cells[n]['lake'] and n not in in_from:
                in_from[n] = in_from[k] + 1
                queue.append(n)

    def ring(k, d):
        q, rr = to_axial(*k)
        return [from_axial(q + dq, rr + dr_) for dq in range(-d, d + 1) for dr_ in range(-d, d + 1)
                if max(abs(dq), abs(dr_), abs(dq + dr_)) == d]

    def island_bridge(island):
        best = None
        for k in island:
            for dq, dr_ in AXES:
                q, rr = to_axial(*k)
                row = []
                while True:
                    q, rr = q + dq, rr + dr_
                    n = from_axial(q, rr)
                    if n in island:
                        row = None
                        break
                    if not (n in cells and cells[n]['lake']):
                        break
                    row.append(n)
                if not row or not 4 <= len(row) <= 5 or n not in cells:
                    continue
                w = cells[n]
                if w['river'] or w['wall'] or w.get('chasm') or \
                        any(cells[m]['river'] and not cells[m]['lake'] for m in neighbors(*n)):
                    continue
                score = math.dist(world(*n), TOWN)
                if best is None or score < best[0]:
                    best = (score, row, n, k)
        return best

    island, isle_bridge = None, None
    for centre in sorted((k for k, d in in_from.items() if d >= 6), key=lambda k: math.dist(world(*k), TOWN)):
        cand = [centre] + ring(centre, 1)
        extra = sorted((k for k in ring(centre, 2) if in_from.get(k, 0) >= 5),
                       key=lambda k: hnoise(*world(*k), 1.3, 91))
        cand += extra[:4]
        if len(cand) != 11 or min(in_from[k] for k in cand) not in (5, 6):
            continue
        found = island_bridge(set(cand))
        if found:
            island, isle_bridge = cand, found
            break
    assert island, 'no room for the island'
    for k in island:
        v = cells[k]
        v.update(lake=False, river=False, island=True, h=H_LAKE + 0.9)
    _, isle_row, isle_shore, isle_end = isle_bridge
    for k in isle_row:
        cells[k]['bridge'] = True
    cells[isle_shore]['clear'] = True

    # The brook: a fork of the river where it's come down (Maynard, 12-11: its own stream,
    # with a spring, before), to the cave mouth's drain, through a gully in the rock. Its
    # water stands as high as the river's where it leaves it (the drain takes only a little
    # of it), its banks above that all the way, so it leaves the river where that's low
    # enough for the cove in front of the cave mouth; its bed falling toward the drain, so
    # it runs that way (Maynard, 12-11), winding as it goes
    bi = min(range(len(RIVER)), key=lambda i: abs(LENGTHS[i] - BROOK_T))
    bx, by = RIVER[bi]
    ex_, ey_ = fx, fy + 0.9
    dx_, dy_ = ex_ - bx, ey_ - by
    span = math.hypot(dx_, dy_)
    nx_, ny_ = -dy_ / span, dx_ / span
    brook_line = [(bx + dx_ * u + nx_ * off, by + dy_ * u + ny_ * off)
                  for i in range(41) for u in [i / 40]
                  for off in [BROOK_WIND * math.sin(u * math.pi * BROOK_BENDS) * math.sin(u * math.pi) ** 0.5]]
    brook = []
    for (r, c), v in cells.items():
        if v['river'] or v.get('chasm') or (r, c) in front:
            continue
        best = min(seg(v['x'], v['y'], brook_line[i], brook_line[i + 1]) for i in range(len(brook_line) - 1))
        if best[0] < 0.6:
            brook.append(((r, c), best[1] + brook_line_index(v['x'], v['y'], brook_line)))
    brook.sort(key=lambda b: b[1])
    # (Its head (Maynard, 12-11): where it forked, the rapids ran lower than the brook
    # stood, so its first cells were a dry sill. It's cut from a little way along it, up to
    # the river higher up: where the river's middle is as high as the brook's water can
    # stand, under its banks; the river's edges by its head are cut as low, so the river
    # runs into it there and it stands as high as the river's water, and nowhere lower)
    level = bank(BROOK_T)
    assert level - 0.2 < cove_h, 'the brook would flood the cove: fork it further down'
    def hexes(a, b):
        (q0, r0), (q1, r1) = to_axial(*a), to_axial(*b)
        return max(abs(q0 - q1), abs(r0 - r1), abs(q0 + r0 - q1 - r1))
    brook = brook[next(i for i, b in enumerate(brook) if hexes(b[0], brook[0][0]) >= BROOK_HEAD):]
    join = max((k for k, v in cells.items() if v['river'] and v['middle'] and not v['lake'] and not v.get('bridge') and
                1.2 <= v['t'] < BROOK_T and v['h'] - MIDDLE_CUT <= level - 0.2 - BROOK_UNDER),
               key=lambda k: cells[k]['h'])
    hx_, hy_ = cells[brook[0][0]]['x'], cells[brook[0][0]]['y']
    jx_, jy_ = cells[join]['x'], cells[join]['y']
    head = sorted(((r, c) for (r, c), v in cells.items() if not (v['river'] or v.get('chasm')) and
                   (r, c) not in front and seg(v['x'], v['y'], (jx_, jy_), (hx_, hy_))[0] < 0.6 and
                   (r, c) not in {b[0] for b in brook}),
                  key=lambda k: seg(cells[k]['x'], cells[k]['y'], (jx_, jy_), (hx_, hy_))[1])
    brook = [(k, -1) for k in head] + brook
    for k in {n for h in head for n in neighbors(*h)}:
        if cells[k]['river'] and not cells[k]['middle']:
            cells[k]['h'] = cells[join]['h'] - MIDDLE_CUT + EDGE_CUT
    assert cells[join]['h'] - MIDDLE_CUT > level - BROOK_BED - BROOK_CUT + 0.15, 'the brook\'s head would be dry'
    for i, ((r, c), _) in enumerate(brook):
        v = cells[(r, c)]
        i = max(0, i - len(head))   # (its head as low as where it joins)
        v.update(brook=True, wall=False, h=level - BROOK_BED - BROOK_FALL * i / max(1, len(brook) - len(head) - 1))
    for (r, c), _ in brook:
        # (Its banks above the river's water where it leaves it)
        for n in neighbors(r, c):
            w = cells[n]
            if not (w['river'] or w['wall'] or w.get('chasm') or w.get('brook')):
                w['h'] = max(w['h'], level - 0.2)
    assert brook and any(cells[n]['river'] for n in neighbors(*brook[0][0])), 'the brook doesn\'t leave the river'
    cells[brook[-1][0]]['drain'] = True

    # The town: its buildings, each level, a door in the wall toward the town's square
    # (Maynard, 12-11: toward the middle of the map; they were all in the south wall), the
    # square just outside the general store's
    buildings = []

    def doors_of(r0, c0, h, w, side):
        """The ways a building's door can be on side ('n', 's', 'e' or 'w'): [(door, facing,
        front)], facing in the game's order (hc.hex.dirs: ne, e, se, sw, w, nw; see GDIRS).
        The game draws a door across its cell between its facing's next but one way back
        and the next but one on (f - 1 and f + 2), the two cells its facing's on, and the
        one past it, out (see RenderCells.axisOf): so a north or south door's in the row,
        facing straight out of it; an east or west one, where the wall zigzags, in a row
        where one of those two is the wall above or below it, the other a jamb outside
        (the east wall's odd rows, the west's even: odd rows are indented), nearest the
        middle."""
        if side in 'ew':
            rows = sorted((r for r in range(r0 + 1, r0 + h - 1) if (r & 1) == (side == 'e')),
                          key=lambda r: abs(r - (r0 + (h - 1) / 2)))
            c, out = (c0 + w - 1, 1) if side == 'e' else (c0, 4)
            return [((r, c), f, gstep((r, c), out)) for r in rows for f in ((0, 1) if side == 'e' else (3, 4))]
        r, f = (r0 + h - 1, 2) if side == 's' else (r0, 5)
        door = (r, c0 + w // 2)
        return [(door, f, gstep(door, f)), (door, f, gstep(door, f + 1))]

    def place(cx, cy, h, w, inside, name, toward, near=None, front_in=None):
        spots = sorted(((r, c) for r in range(H) for c in range(W)),
                       key=lambda k: math.dist(world(*k), (cx, cy)))
        for r0, c0 in spots[:400]:
            if near is not None and math.dist(world(r0, c0), (cx, cy)) > near:
                break
            keys = [(r, c) for r in range(r0, r0 + h) for c in range(c0, c0 + w)]
            if any(k not in cells for k in keys):
                continue
            bad = any(cells[k]['river'] or cells[k]['wall'] or cells[k].get('used') or cells[k].get('brook') or
                      cells[k].get('chasm') or cells[k].get('square') or k in EDIT_CELLS for k in keys)
            bad = bad or any(cells[n]['river'] or cells[n].get('used') for k in keys for n in neighbors(*k))
            hs = [cells[k]['h'] for k in keys]
            if bad or max(hs) - min(hs) > 1.0:
                continue
            level = sum(hs) / len(hs)
            # (Its door in the wall nearest facing what it's toward; onto ground a step from
            # its floor at most, away from the river)
            mx, my = c0 + (w - 1) / 2 + 0.25, (r0 + (h - 1) / 2) * SQ
            ux, uy = toward[0] - mx, toward[1] - my
            facing = {'n': -uy, 's': uy, 'e': ux, 'w': -ux}
            sides = sorted((s for s in 'nsew' if facing[s] > 0),
                           key=lambda s: -facing[s] / ({'n': h, 's': h, 'e': w, 'w': w}[s] ** 0.5))
            edges = {k for k in keys if k[0] in (r0, r0 + h - 1) or k[1] in (c0, c0 + w - 1)}
            found = None
            for side in sides:
                for door, f, fr in doors_of(r0, c0, h, w, side):
                    # (Its wall straight through it (Maynard, 12-11): the building's, or a jamb
                    # outside it; its floor behind it)
                    if gstep(door, f + 3) in edges or gstep(door, f + 3) not in keys:
                        continue
                    ends = [gstep(door, f - 1), gstep(door, f + 2)]
                    if any(n in keys and n not in edges for n in ends):
                        continue
                    jambs = [n for n in ends if n not in keys]
                    if any(n not in cells or n == fr or cells[n]['river'] or cells[n]['wall'] or cells[n].get('used') or
                           cells[n].get('brook') or cells[n].get('chasm') or cells[n].get('square') or cells[n].get('bridge') or
                           n in EDIT_CELLS for n in jambs):
                        continue
                    if not (fr not in cells or fr in keys or cells[fr]['river'] or cells[fr].get('used') or
                            (front_in and fr not in front_in) or
                            any(cells[n]['river'] or cells[n].get('bridge') for n in neighbors(*fr)) or
                            sum(1 for n in neighbors(*fr) if n not in keys and n not in jambs and
                                abs(cells[n]['h'] - level) <= 0.4) < 2):
                        found = (side, door, f, fr, jambs)
                        break
                if found:
                    break
            if not found:
                continue
            side, door, f, fr, jambs = found
            for k in keys:
                v = cells[k]
                v['used'] = True
                v['h'] = level
                edge = k[0] in (r0, r0 + h - 1) or k[1] in (c0, c0 + w - 1)
                v['char'] = '#' if edge else '_'
            for k in jambs:
                cells[k].update(used=True, h=level, char='#')
            cells[door]['char'] = DOORS[f]
            for (r, c, ch) in inside(r0, c0, h, w, door, f):
                cells[(r, c)]['char'] = ch
            for k in keys + jambs:
                for n in neighbors(*k):
                    cells[n]['clear'] = True
            # (In front of the door, level with it)
            cells[fr]['h'] = level
            buildings.append({'name': name, 'door': door, 'front': fr, 'level': level, 'box': (r0, c0, h, w)})
            return True
        if near is None:
            print('no room for', name, 'near', cx, cy, file=sys.stderr)
        return False

    # The way down to the undercroft (Maynard, 12-20): outside a building (the shrine, if
    # there's room by it; else the smithy, else a house), along its wall, STAIR_STEPS cells
    # down STEP each (a human's step: no climbing) to a door, walls round it, and behind
    # it the undercroft's level bridge, one cell (its place, 'u'), walls round that; the
    # run along the row just outside the building's north or south wall, down to the east
    # or the west, its last step beside the building, on ground about level with its
    # floor, clear of everything else (and of the buildings' doors). Its cells' heights as
    # they go down.
    stair = {}

    def undercroft_stair(names):
        for b in [bld for name in names for bld in buildings if bld['name'] == name]:
            r0, c0, h, w = b['box']
            level = b['level']
            for r in (r0 + h, r0 - 1):
                for d in (1, 4):   # (down to the east, or the west: GDIRS' e, w)
                    # (Its last step beside the building's wall, as near its corner as fits)
                    for c in (range(c0 + w - 1, c0 - 1, -1) if d == 1 else range(c0, c0 + w)):
                        run = [(r, c)]
                        for _ in range(STAIR_STEPS - 1):
                            run.insert(0, gstep(run[0], d + 3))
                        door = gstep(run[-1], d)
                        bridge = gstep(door, d)
                        if fits(run, door, bridge, level):
                            lay(run, door, bridge, d, level)
                            return b['name']
        raise AssertionError('no room for the stair down to the undercroft')

    def fits(run, door, bridge, level):
        ks = run + [door, bridge]
        around = [n for k in (door, bridge) for n in neighbors(*k) if n not in ks]
        if any(k not in cells for k in ks + around):
            return False
        if any(cells[k]['river'] or cells[k]['wall'] or cells[k].get('used') or cells[k].get('brook') or
               cells[k].get('chasm') or cells[k].get('square') or cells[k].get('bridge') or k in EDIT_CELLS or
               abs(cells[k]['h'] - level) > 0.6 for k in ks):
            return False
        if any(cells[n]['river'] or cells[n].get('brook') or n in EDIT_CELLS or
               (cells[n].get('used') and cells[n].get('char') not in ('#', '_')) for n in around):
            return False
        return not any(k == bld['front'] or k in neighbors(*bld['front']) for bld in buildings for k in ks + around)

    def lay(run, door, bridge, d, level):
        ks = run + [door, bridge]
        around = [n for k in (door, bridge) for n in neighbors(*k) if n not in ks]
        for i, k in enumerate(run):
            cells[k].update(used=True, clear=True, char='z', h=level - STEP * (i + 1))
        cells[door].update(used=True, clear=True, char='k', h=level - STEP * STAIR_STEPS)
        cells[bridge].update(used=True, clear=True, char='u', h=level - STEP * STAIR_STEPS)
        for k in around:
            if cells[k].get('char') != '_':
                cells[k].update(used=True, clear=True, char='#', h=level)
        for k in ks + around:
            for m in neighbors(*k):
                cells[m]['clear'] = True
        stair.update(door=door, bridge=bridge, facing=(d + 3) % 6, face=['ne', 'e', 'se', 'sw', 'w', 'nw'][(d + 3) % 6])

    def inside_store(r0, c0, h, w, door, f):
        # (Where you start two in from the door, the counter next in, or beside you, on the
        # floor, not by the door)
        def floor(k):
            return r0 < k[0] < r0 + h - 1 and c0 < k[1] < c0 + w - 1
        start = gstep(gstep(door, f + 3), f + 3)
        counter = next(k for k in [gstep(start, f + 3)] + [gstep(start, d) for d in range(6)]
                       if floor(k) and k not in neighbors(*door) and k != door)
        return [(*counter, 'C'), (*start, '@')]

    def middle(ch):
        return lambda r0, c0, h, w, door, f: [(r0 + h // 2, c0 + w // 2, ch)]

    tx, ty = TOWN
    # The square: the open ground nearest the town's middle with room round it, away from
    # the river, about level; the store north of it, its door onto it; level with its floor
    def roomy(k):
        x0, y0 = world(*k)
        near = [v for v in cells.values() if math.dist((v['x'], v['y']), (x0, y0)) <= SQUARE_RADIUS + 1.2]
        hs = [v['h'] for v in near]
        return not any(v['river'] or v['wall'] or v.get('brook') or v.get('chasm') for v in near) and max(hs) - min(hs) < 1.2
    for sqk in sorted((k for k in cells if math.dist(world(*k), TOWN) < 14), key=lambda k: math.dist(world(*k), TOWN)):
        if not roomy(sqk):
            continue
        sq = world(*sqk)
        square = [k for k, v in cells.items() if math.dist((v['x'], v['y']), sq) <= SQUARE_RADIUS]
        for k in square:
            cells[k]['square'] = True
        onto = set(square) | {n for k in square for n in neighbors(*k)}
        if any(place(sq[0] + ox, sq[1] + oy, 5, 7, inside_store, 'store', sq, near=4, front_in=onto)
               for ox, oy in [(0, -5.5), (-6.5, 0), (6.5, 0), (0, 5.5)]):
            break
        for k in square:
            cells[k].pop('square')
    else:
        raise AssertionError('no room for the square and the store by it')
    for k in square:
        cells[k].update(path=True, clear=True)
    # (A fire in the middle of it: Maynard, 12-23)
    cells[sqk]['char'] = 'I'
    store = buildings[0]
    for k in square:
        cells[k]['h'] = store['level']
    # (The blacksmith's counter by its forge: Maynard, 12-24)
    smithy = lambda r0, c0, h, w, door, f: [*middle('F')(r0, c0, h, w, door, f), (r0 + 3, c0 + 1, 'B')]
    place(tx + 8, ty - 4, 5, 6, smithy, 'smithy', sq)
    place(tx - 2, ty + 6, 4, 5, middle('O'), 'shrine', sq)
    for i, (hx, hy) in enumerate([(tx - 12, ty + 2), (tx - 9, ty - 10), (tx + 2, ty - 12), (tx + 11, ty + 5),
                                  (tx + 6, ty + 11), (tx - 8, ty + 10), (tx + 13, ty - 9), (tx - 14, ty - 5)]):
        # (The one north-east of the store is the apothecary: Maynard, 12-23; and the one
        # north-west of the smithy the leather shop: 12-24. Their counters are in the back row,
        # clear of the door)
        counter = {APOTHECARY: 'A', LEATHER: 'H'}.get(i)
        place(hx, hy, 4, 5, (lambda r0, c0, h, w, door, f: [(r0 + 1, c0 + w // 2, counter)]) if counter else lambda *a: [],
              'house %d' % (i + 1), sq)
    stair['by'] = undercroft_stair(['shrine', 'smithy'] + ['house %d' % i for i in range(1, 9)])
    print('undercroft stair by the', stair['by'], file=sys.stderr)

    # Bridges: across the river where it's narrowest along a hex axis, from ground to
    # ground; the first nearest the town's middle, more where a building can't reach one
    def axis_run(k, d):
        q, rr = to_axial(*k)
        dq, dr_ = AXES[d]
        while True:
            q, rr = q + dq, rr + dr_
            k2 = from_axial(q, rr)
            if k2 not in cells:
                return
            yield k2

    bridges = []

    def make_bridge(near):
        mids = sorted((k for k, v in cells.items() if v['middle'] and v['river'] and not v.get('bridge') and not v['lake']),
                      key=lambda k: math.dist(world(*k), near))
        for mid in mids[:12]:
            best = None
            for d in range(3):
                row, ends = [mid], []
                for dd in (d, d + 3):
                    for k in axis_run(mid, dd):
                        if not cells[k]['river']:
                            ends.append(k)
                            break
                        row.append(k)
                if len(ends) == 2 and all(not cells[e]['wall'] and not cells[e].get('used') and not cells[e].get('brook')
                                          for e in ends) and \
                        abs(cells[ends[0]]['h'] - cells[ends[1]]['h']) < 0.7 and (best is None or len(row) < len(best[0])):
                    best = (row, ends)
            if best and not any(math.dist(world(*best[1][0]), world(*e)) < 6 for b in bridges for e in b):
                for k in best[0]:
                    cells[k]['bridge'] = True
                for e in best[1]:
                    cells[e]['clear'] = True
                bridges.append(best[1])
                return best[1]
        return None

    make_bridge(TOWN)
    # (And more, Maynard, 12-11: two on the river through the forest in the north, and one
    # on its way from the lake to the chasm in the south)
    for t in [MOUNTAIN_RUN + 8, MOUNTAIN_RUN + 20,
              LAKE_OUT + 0.45 * (RIVER_LEN - LAKE_OUT)]:
        at = RIVER[min(range(len(RIVER)), key=lambda i: abs(LENGTHS[i] - t))]
        if not make_bridge(at):
            print('no bridge near', at, file=sys.stderr)

    # Paths: the cheapest ways over level ground (none over the river but by a bridge)
    def cost(k, n):
        v, w = cells[k], cells[n]
        if w['wall'] or w.get('chasm') or (w['river'] and not w.get('bridge')) or w.get('brook'):
            return None
        if w.get('used'):
            return None
        # (A bridge's deck runs from bank to bank: no climb onto it or along it)
        rise = 0 if v.get('bridge') or w.get('bridge') else abs(w['h'] - v['h'])
        if rise > 0.45:
            return None
        # (Out of the town, dearer here and cheaper there, so the paths through the forest
        # wind: Maynard, 12-11, the path to the cave mouth)
        x, y = w['x'], w['y']
        wander = 1 + PATH_WANDER * ((1 + hnoise(x, y, 5, 121)) / 2) ** 2 * smooth((math.dist((x, y), TOWN) - TOWN_RADIUS) / 4)
        return (1 + 6 * rise) * wander

    def reach(a):
        dist = {a: 0}
        prev = {}
        heap = [(0, a)]
        while heap:
            g, k = heapq.heappop(heap)
            if g > dist[k]:
                continue
            for n in neighbors(*k):
                cc = cost(k, n)
                if cc is not None and g + cc < dist.get(n, 1e18):
                    dist[n] = g + cc
                    prev[n] = k
                    heapq.heappush(heap, (g + cc, n))
        return dist, prev

    mouth_front = (mr + 1, mc)
    fronts = [bld['front'] for bld in buildings] + [mouth_front, isle_shore]
    # (A bridge more for each that can't reach one)
    for f in fronts:
        dist, _ = reach(f)
        if not any(e in dist for b in bridges for e in b):
            if not make_bridge(world(*f)):
                print('no bridge for', f, file=sys.stderr)
    # (Joined: the cheapest routes between them, as a tree spanning them all)
    # (And where each of Maynard's paths (see EDITS) begins, so they're joined to the rest
    # wherever the buildings are)
    starts = [next((r, c) for r, c, ch in group if ch == ',') for _, group in EDITS if any(ch == ',' for _, _, ch in group)]
    # (And, so the path to the cave mouth winds, points it goes by, off to one side of the
    # way there then the other)
    mx0, my0 = world(*mouth_front)
    ux0, uy0 = sq[0] - mx0, sq[1] - my0
    ul = math.hypot(ux0, uy0)
    via = []
    for f, off in CAVE_PATH_BENDS:
        px, py = mx0 + ux0 * f - uy0 / ul * off, my0 + uy0 * f + ux0 / ul * off
        k = min((k for k, v in cells.items() if cost(k, k) is not None and not v.get('clear')),
                key=lambda k: math.dist(world(*k), (px, py)))
        via.append(k)
    nodes = fronts + [e for b in bridges for e in b] + [isle_end] + [k for k in starts if not cells[k]['wall']] + via
    found = [reach(n) for n in nodes]
    pairs = sorted((found[i][0][nodes[j]], i, j) for i in range(len(nodes)) for j in range(i + 1, len(nodes))
                   if nodes[j] in found[i][0])
    group = list(range(len(nodes)))

    def root(i):
        while group[i] != i:
            i = group[i]
        return i
    for _, i, j in pairs:
        if root(i) != root(j):
            group[root(i)] = root(j)
            k = nodes[j]
            while k != nodes[i]:
                v = cells[k]
                if not v.get('bridge'):
                    v['path'] = True
                k = found[i][1][k]
            cells[nodes[i]]['path'] = True
    if len({root(i) for i in range(len(nodes))}) > 1:
        print('the paths aren\'t all joined:', [(nodes[i], root(i)) for i in range(len(nodes))], file=sys.stderr)

    # The legend's characters
    def char(v, k):
        if v.get('char'):
            return v['char']
        if v.get('mouth'):
            return '=' if k == mouth[0] else 'M'
        if v['wall']:
            return 'M'
        if v.get('chasm'):
            return 'X'
        if v.get('lake'):
            return 'b' if v.get('bridge') else 'L'
        if v['river']:
            if v.get('bridge'):
                return '~' if v['middle'] else '^'
            if v['t'] < 1.2 and v['middle']:
                return 'S'
            return 'q' if v['middle'] else 'r'
        if v.get('brook'):
            return '%' if v.get('drain') else 'w'
        if v.get('path'):
            return ','
        if v.get('island'):
            return 't'
        town = math.dist((v['x'], v['y']), TOWN)
        rel = v['h'] - v['bk']
        if v.get('cove') or v.get('clear'):
            return 'g' if v['rock'] else '.'
        if v['rock']:
            return 'G' if v['slope_trees'] and rel < 7 else 'g'
        if town < TOWN_RADIUS:
            return '.'
        if town < TOWN_RADIUS + 4:
            return 't'
        return 'T'

    legend = {
        'M': ({'solid': 'mountain'}, 'the mountains: nothing breaks them, or climbs them'),
        'N': ({'solid': 'mountain'}, 'the higher mountains'),
        '=': ({'place': 'cave_mouth'}, 'the cave mouth: a level bridge to the Caverns, 2 long, along its row'),
        '.': ({}, 'open ground'),
        't': ({'fixture': 'tree', 'chance': 10}, 'meadow, a tree here and there'),
        'T': ({'fixture': 'tree', 'chance': TREE_CHANCE['T']}, 'the forest, where it\'s dense: its clumps'),
        'f': ({'fixture': 'tree', 'chance': TREE_CHANCE['f']}, 'the forest, thinner'),
        'g': ({'solid': 'granite_boulder'}, 'rock, the mountains\' feet and the ridges'),
        'G': ({'solid': 'granite_boulder', 'fixture': 'tree', 'chance': 30}, 'rock with trees, part way up'),
        ',': ({'solid': 'path'}, 'a dirt path'),
        '#': ({'solid': 'town_wall', 'height': 5}, 'a building\'s walls, 5 m high: they can\'t be climbed'),
        'z': ({'solid': 'stone_wall'}, 'the stair down to the undercroft, by the %s, a step down at a time' % stair['by']),
        'k': ({'solid': 'stone_wall', 'fixture': 'undercroft_door', 'chance': 100, 'facing': stair['facing']},
              'the door at the stair\'s foot, facing up it, barred on the other side (Maynard, 1-1)'),
        'u': ({'place': 'undercroft'}, 'the way into the undercroft, at the stair\'s foot, behind its door: a level bridge, 1 long'),
        '_': ({'solid': 'stone_wall'}, 'a building\'s floor'),
        **{ch: ({'solid': 'stone_wall', 'fixture': 'town_door', 'chance': 100, 'facing': f},
                'a building\'s door, facing %s, toward the square' % ['north-east', 'east', 'south-east', 'south-west', 'west', 'north-west'][f])
           for f, ch in enumerate(DOORS)},
        '@': ({'start': True, 'solid': 'stone_wall'}, 'where you start, at the store\'s counter'),
        'C': ({'solid': 'stone_wall', 'fixture': 'store_counter', 'chance': 100}, 'the general store\'s counter'),
        'I': ({'solid': 'path', 'fixture': 'fire_pit', 'chance': 100}, 'the fire in the middle of the square, that\'s never let go out'),
        'Y': ({'fixture': 'wormwood_patch', 'chance': 100}, 'wormwood, along the road south-east to the chasm'),
        'A': ({'solid': 'stone_wall', 'fixture': 'apothecary_counter', 'chance': 100}, 'the apothecary\'s counter'),
        'B': ({'solid': 'stone_wall', 'fixture': 'blacksmith_counter', 'chance': 100}, 'the blacksmith\'s counter, in the smithy'),
        'H': ({'solid': 'stone_wall', 'fixture': 'leather_counter', 'chance': 100}, 'the leather shop\'s counter'),
        '!': ({'fixture': 'signpost', 'chance': 100, 'signs': SIGNS}, 'the signpost at the edge of the square, by the bridge'),
        'F': ({'solid': 'stone_wall', 'fixture': 'forge', 'chance': 100}, 'the smithy\'s forge'),
        'O': ({'solid': 'stone_wall', 'fixture': 'font', 'chance': 100}, 'the shrine\'s font'),
        'X': ({'hole': 'chasm', 'stream': 'river'}, 'the chasm: where the river runs out'),
        'r': ({'stream': 'river', 'depth': EDGE_CUT}, 'the river\'s edges'),
        'q': ({'stream': 'river', 'depth': MIDDLE_CUT}, 'the river\'s deep middle'),
        'S': ({'stream': 'river', 'depth': 0.8, 'spring': True}, 'the river\'s springs, in the notch'),
        '^': ({'stream': 'river', 'depth': 0.8, 'bridge': 'wooden_bridge'}, 'the bridge, over the river\'s edges'),
        '~': ({'stream': 'river', 'depth': 2.3, 'bridge': 'wooden_bridge'}, 'the bridge, over its middle'),
        'L': ({'stream': 'river', 'depth': 4.0}, 'the lake the river runs through: deep, but by its shores'),
        'b': ({'stream': 'river', 'depth': 4.0, 'bridge': 'wooden_bridge'}, 'the bridge to the lake\'s island'),
        'Q': ({'solid': 'granite_boulder', 'bridge': 'stone_bridge'}, 'the stone bridge across the canyon, over its rocks'),
        'R': ({'stream': 'river', 'depth': 0.8, 'bridge': 'stone_bridge'}, 'the stone bridge, over the river'),
        'P': ({'stream': 'river', 'depth': 2.3, 'bridge': 'stone_bridge'}, 'the stone bridge, over the river\'s middle'),
        'w': ({'stream': 'river', 'depth': BROOK_CUT}, 'the brook, a fork of the river'),
        '%': ({'stream': 'river', 'depth': BROOK_CUT, 'drain': True}, 'the brook\'s foot, by the cave mouth: a drain'),
        'K': ({'solid': 'granite_boulder', 'fixture': 'creeper_fissure', 'chance': 100},
              'a creeper fissure in the rock (the first, below the cave mouth): creepers crawl out of it'),
        'J': ({'fixture': 'creeper_fissure', 'chance': 100}, 'a creeper fissure in the ground: creepers crawl out of it'),
    }

    # The chasm, as high as the lowest ground on its rim: it's drawn a few meters below
    # that (see View.heightOf: a hole's relief, less HOLE_DEPTH), below all round it
    brink = [w['h'] for k, v in cells.items() if v.get('chasm') for n in neighbors(*k)
             for w in [cells[n]] if not (w.get('chasm') or w['wall'])]
    for v in cells.values():
        if v.get('chasm'):
            v['h'] = min(brink)

    # The heights: shifted so the cave mouth's floor is at 0, as the Caverns' start is
    shift = -cove_h
    print('cove', round(cove_h, 2), 'bank', round(bank(0), 2), round(bank(MOUNTAIN_RUN), 2), round(bank(RIVER_LEN), 2),
          'max', round(max(v['h'] for v in cells.values() if not v['wall']), 2), 'river len', round(RIVER_LEN), file=sys.stderr)
    for v in cells.values():
        v['h'] += shift
    lows = [v['h'] for v in cells.values() if not v['wall']]
    base = math.floor(min(lows) / STEP) * STEP
    grid = {k: char(v, k) for k, v in cells.items()}
    # (A bit of mountain cut off from the range, the edge gone in and out round it: rock;
    # not one a path goes round, as the cave mouth's winds round a knob of it)
    seen = set()
    for k0, ch in grid.items():
        if ch != 'M' or k0 in seen:
            continue
        part, queue = [], [k0]
        seen.add(k0)
        while queue:
            k = queue.pop()
            part.append(k)
            for n in neighbors(*k):
                if n in grid and grid[n] == 'M' and n not in seen:
                    seen.add(n)
                    queue.append(n)
        if len(part) < 12 and not any(k[0] in (0, H - 1) or k[1] in (0, W - 1) for k in part) and \
                not any(grid.get(n) == ',' or (r, c) in EDIT_CELLS for k in part for n in neighbors(*k) for r, c in [n]):
            print('a bit of mountain on its own, made rock:', len(part), 'cells at', part[0], file=sys.stderr)
            for k in part:
                grid[k] = 'g'

    # The forest: a few small clearings in the middle of it, then thinned (about a quarter
    # fewer trees than it had), but for dense clumps
    def trees(g, chance=TREE_CHANCE):
        return sum(chance.get(ch, 0) for ch in g.values()) / 100
    before = trees(grid, TREE_CHANCE_BEFORE)
    deep = {k: 0 for k, ch in grid.items() if ch != 'T'}
    queue = list(deep)
    for k in queue:
        for n in neighbors(*k):
            if n in cells and n not in deep:
                deep[n] = deep[k] + 1
                queue.append(n)
    clearings = []
    for k in sorted((k for k, d in deep.items() if d >= 5), key=lambda k: (-deep[k], hnoise(*world(*k), 1.7, 83))):
        if len(clearings) < 6 and all(math.dist(world(*k), world(*o)) > 14 for o in clearings):
            clearings.append(k)
    for o in clearings:
        for d in (1, 2, 3):
            for k in [o] + [n for i in range(1, d + 1) for n in ring(o, i)]:
                if k in grid and grid[k] == 'T':
                    grid[k] = '.' if d < 3 and (d < 2 or hnoise(*world(*k), 1.1, 84) > -0.3) else 't'
    clump = {k: hnoise(*world(*k), 7, 81) + 0.4 * hnoise(*world(*k), 3, 82) for k, ch in grid.items() if ch == 'T'}
    lo, hi = -2.0, 2.0
    for _ in range(40):
        mid = (lo + hi) / 2
        thinned = {**grid, **{k: 'T' if c > mid else 'f' for k, c in clump.items()}}
        lo, hi = (mid, hi) if trees(thinned) > 0.75 * before else (lo, mid)
    grid.update({k: 'T' if c > hi else 'f' for k, c in clump.items()})
    print('trees', round(before), '->', round(trees(grid)), 'clearings', clearings, file=sys.stderr)

    # Maynard's edits (see EDITS), group by group: not over the water, the island or a
    # bridge, nor trees or meadow over a path; and a group of them that would leave a bit
    # of path on its own, or a door off the paths, left out (the paths have moved: it no
    # longer fits)
    def paths_join(g):
        start = [k for k, ch in g.items() if ch == '=']
        seen = set(start)
        queue = list(start)
        for k in queue:
            for n in neighbors(*k):
                if n in g and n not in seen and g[n] in ',^~bQRP' + DOORS:
                    seen.add(n)
                    if g[n] not in DOORS:
                        queue.append(n)
        return all(k in seen for k, ch in g.items() if ch == ',' or ch in DOORS)
    for name, group in EDITS:
        fit = {(r, c): ch for r, c, ch in group
               if not (cells[(r, c)]['river'] or cells[(r, c)].get('island') or cells[(r, c)].get('bridge') or
                       cells[(r, c)].get('brook') or (ch != ',' and grid[(r, c)] == ',' and (r, c) not in CUT_CELLS))}
        if len(fit) < len(group):
            print('edits left out (on the water or a path):', name, sorted(set((r, c) for r, c, _ in group) - set(fit)),
                  file=sys.stderr)
        if paths_join({**grid, **fit}) or not paths_join(grid):
            grid.update(fit)
        else:
            print('edits left out (the paths have moved):', name, file=sys.stderr)
    for k in WORMWOOD:
        if grid[k] in 'tfT.':
            grid[k] = 'Y'
        else:
            print('wormwood left out, on', grid[k], k, file=sys.stderr)
    if grid[SIGNPOST] in 'tfT.,':
        grid[SIGNPOST] = '!'
    else:
        print('the signpost left out, on', grid[SIGNPOST], file=sys.stderr)
    # The canyon (Maynard, 12-11): a stone bridge across it, high over where the river
    # starts, from a landing cut in the rock on either side; and a trail up to each, from
    # the cove in front of the cave mouth and from the forest, rising evenly, no more than a
    # height step a cell (less than a step up: no climbing), so a piece can wind its way up.
    # The mountains by them are raised over them as ever (see below).
    for k in CANYON_BRIDGE:
        assert grid[k] in 'grq', ('the canyon bridge isn\'t over the canyon', k, grid[k])
        grid[k] = {'r': 'R', 'q': 'P'}.get(grid[k], 'Q')
        cells[k]['bridge'] = True
    feet = []
    for name, points in TRAILS:
        path = [points[0]]
        for a, b in zip(points, points[1:]):
            path += hex_line(a, b)[1:]
        assert len(set(path)) == len(path), ('the trail crosses itself', name)
        start = cells[path[0]]['h']
        assert (CANYON_HIGH - start) / (len(path) - 1) <= STEP + 1e-9, ('the trail\'s too short to rise evenly', name, len(path), 'needs', math.ceil((CANYON_HIGH - start) / STEP) + 1)
        for i, k in enumerate(path):
            v = cells[k]
            assert not (v['river'] or v.get('brook') or v.get('used') or v.get('bridge')), ('the trail\'s in the way', name, k)
            grid[k] = ','
            v['h'] = start + (CANYON_HIGH - start) * i / (len(path) - 1)
        assert path[-1] in CANYON_LANDINGS, ('the trail doesn\'t reach a landing', name)
        feet.append(path[0])
    if not paths_join(grid):
        print('a path or door isn\'t joined to the rest', file=sys.stderr)
    # (Each trail's foot walked to from the start, a step at a time, as its height's
    # written, no more than a human's step up or down (0.43 m), over the wooden bridges but
    # not the stone one, nor through water)
    def written_h(k):
        return base + STEP * round((cells[k]['h'] - base) / STEP)
    start = next(k for k, ch in grid.items() if ch == '@')
    walked, queue = {start}, [start]
    for k in queue:
        for n in neighbors(*k):
            ch = grid.get(n)
            if n in walked or ch is None or ch in 'MN#XrqLwS%=ACFOQRP':
                continue
            if ch not in '^~b' and grid[k] not in '^~b' and abs(written_h(n) - written_h(k)) > 0.43:
                continue
            walked.add(n)
            queue.append(n)
    for k in feet:
        assert k in walked, ('a trail\'s foot can\'t be walked to from the town', k)

    # A creeper fissure below the cave mouth (Maynard, 12-11: the first of the creature
    # generators): the rock nearest FISSURE_AT from the mouth (where Maynard put it: its
    # first cell), off the paths and the brook, with open ground all round it (where its
    # creepers come up), and not by the mouth's face (the cells you step into it from)
    mouth_at = next(k for k, ch in grid.items() if ch == '=')
    target = world(mouth_at[0] + FISSURE_AT[0], mouth_at[1] + FISSURE_AT[1])
    face = {gstep(k, 2) for k in (mouth_at, gstep(mouth_at, 1))}
    by_face = face | {n for k in face for n in neighbors(*k)}
    fissure = min((k for k in grid if grid[k] == 'g' and k not in by_face and
                   all(grid.get(n, ' ') in 'g.,tTfG' for n in neighbors(*k))),
                  key=lambda k: math.dist(world(*k), target))
    grid[fissure] = 'K'

    # Five more (Maynard, 12-11: six in all): one by the chasm on the town's side, one on the
    # far (east) side of the lake, and one in each of the three westernmost clearings in the
    # forest. Each on the ground (not a path) nearest where it's wanted, with ground or path
    # all round it, at least FISSURE_CLEAR from where you start (so they stir only once you
    # go out to them), the trees round it gone (so its creepers have room to come up: rock
    # 'K', else 'J')
    def place_fissure(target, ok=lambda k: True):
        k = min((k for k in grid if grid[k] in '.tfTgG' and ok(k) and hexes(k, start) >= FISSURE_CLEAR and
                 all(grid.get(n, ' ') in '.tfTgG,' for n in neighbors(*k))),
                key=lambda k: math.dist(world(*k), target))
        grid[k] = 'K' if grid[k] in 'gG' else 'J'
        for n in neighbors(*k):
            grid[n] = {'T': '.', 'f': '.', 't': '.', 'G': 'g'}.get(grid[n], grid[n])
        return k
    def near(ch, k, d):
        return any(grid.get(n) == ch for i in range(1, d + 1) for n in ring(k, i))
    chasm = [k for k, ch in grid.items() if ch == 'X']
    sx, sy = world(*start)
    brink = min(chasm, key=lambda k: math.dist(world(*k), (sx, sy)))
    bx, by = world(*brink)
    reach = math.dist((bx, by), (sx, sy))
    fissures = [fissure, place_fissure((bx + (sx - bx) * FISSURE_BY_CHASM / reach, by + (sy - by) * FISSURE_BY_CHASM / reach),
                                       lambda k: not near('X', k, 2))]
    lake = [world(*k) for k, ch in grid.items() if ch == 'L']
    fissures.append(place_fissure((max(x for x, _ in lake) + FISSURE_PAST_LAKE, sum(y for _, y in lake) / len(lake)),
                                  lambda k: not near('L', k, 1)))
    for o in sorted(clearings, key=lambda k: world(*k)[0])[:3]:
        fissures.append(place_fissure(world(*o)))
    assert all(math.dist(world(*a), world(*b)) > 12 for a in fissures for b in fissures if a != b), \
        ('creeper fissures too close together', fissures)
    print('fissures', fissures, file=sys.stderr)

    # The mountains: as high as they like (they can't be climbed), but at least 3 m above
    # what's next to them (as its height's written: see digit), rising into the range,
    # rolling up and down along it; the cave mouth in high rock, and the edge of the
    # layout (past it, walls up to the ceiling) as high as the highest
    def digit(h):
        return round((h - base) / STEP)

    def written(k):
        return base + STEP * digit(cells[k]['h'])
    # (Each one's foot: as high as what's next to it, for those at the edge of the range,
    # smoothed in from them, and no lower than MOUNTAIN_FLOOR, so by the chasm they're
    # cliffs; and how far in it is from the nearest)
    mountain = {k for k, ch in grid.items() if ch == 'M'}
    need, foot, src = {}, {}, {}
    for k in mountain:
        by = [written(n) for n in neighbors(*k) if n in grid and n not in mountain and grid[n] != '=']
        if by:
            need[k] = max(by) + 3.0
            foot[k] = max(MOUNTAIN_FLOOR, max(by))
            src[k] = k
    queue = list(src)
    for k in queue:
        for n in neighbors(*k):
            if n in mountain and n not in src:
                src[n] = src[k]
                foot[n] = foot[k]
                queue.append(n)
    inner = [k for k in mountain if k not in need]
    for _ in range(25):
        foot.update({k: sum(foot[n] for n in neighbors(*k) if n in foot) / sum(1 for n in neighbors(*k) if n in foot)
                     for k in inner})
    for k in mountain:
        x, y = world(*k)
        d = math.dist((x, y), world(*src[k])) + 1
        ridged = 1 - 2 * abs(hnoise(x, y, 6, 72))
        cells[k]['h'] = foot[k] + 4.5 + 6.0 * smooth((d - 1) / 9) + 4.0 * ridged + 1.5 * hnoise(x, y, 2.5, 73)
        if k in need:
            cells[k]['h'] = max(cells[k]['h'], need[k])
    peak = max(cells[k]['h'] for k in mountain)
    mouth_at = [k for k, ch in grid.items() if ch == '=']
    mouth_at += [(r, c + 1) for r, c in mouth_at]
    for k in mountain:
        r, c = k
        edge = min(r, H - 1 - r, c, W - 1 - c)
        v = cells[k]
        if edge < 4:
            v['h'] += (peak - v['h']) * smooth((4 - edge) / 4)
        if any(max(abs(a), abs(b), abs(a + b)) <= 2 for m in mouth_at
               for a, b in [(to_axial(*k)[0] - to_axial(*m)[0], to_axial(*k)[1] - to_axial(*m)[1])]):
            v['h'] = peak
    # (Their heights over their own base, the mountains' entries' heights, as there are
    # more of them than a digit covers over the rest's: M's the lower, N's the higher)
    m_base = math.floor((min(cells[k]['h'] for k in mountain) - base) / STEP) * STEP
    n_base = m_base + 40 * STEP
    for k in mountain:
        over = math.ceil((cells[k]['h'] - base - m_base) / STEP - 1e-9)
        if over > 61:
            grid[k] = 'N'
    legend['M'][0]['height'] = round(m_base, 3)
    legend['N'][0]['height'] = round(n_base, 3)
    print('mountains', round(min(cells[k]['h'] for k in mountain), 2), '-', round(peak, 2), file=sys.stderr)

    rows, hrows, used = [], [], set()
    for r in range(H):
        cs, hs = [], []
        for c in range(W):
            v = cells[(r, c)]
            ch = grid[(r, c)]
            used.add(ch)
            cs.append(ch)
            if ch in 'MN':
                d = math.ceil((v['h'] - base - legend[ch][0]['height']) / STEP - 1e-9)
            else:
                d = digit(v['h'])
            assert 0 <= d < 62, (r, c, ch, v['h'], base)
            hs.append(HEIGHT_DIGITS[d])
        rows.append((' ' if r & 1 else '') + ' '.join(cs))
        hrows.append((' ' if r & 1 else '') + ' '.join(hs))
    missing = used - set(legend)
    assert not missing, missing
    assert sum(row.count('@') for row in rows) == 1
    top = peak

    def js(v):
        return json.dumps(v, separators=(', ', ':'))

    order = [ch for ch in legend if ch in used]
    lines = []
    w = lines.append
    w('{')
    w('\t// The town: where a game starts, beside the mountains where the caves begin. Laid out')
    w('\t// by hand (see js/hc/model/map/tile/LayoutTileGenerator.js), made by tools/town.py from')
    w('\t// the shapes of its parts (see claude/town-design.md in the project): a round valley')
    w('\t// in the mountains (that can\'t be climbed), ridges jutting in, the ground rising from')
    w('\t// the river to them; the river down from a notch in them, winding through it, deep in')
    w('\t// its channel, into a lake with an island, and out of it, winding, to the edge of a chasm;')
    w('\t// the town beside it, round its square, its buildings joined by paths, a cliff along')
    w('\t// its south edge (and a few in the forest); the cave mouth in the mountains,')
    w('\t// with a brook, a fork of the river, running into it, and a creeper fissure in the cove')
    w('\t// in front of it, spawning creepers (see js/hc/model/map/spawn/LocalizedSpawnGenerator.js);')
    w('\t// and a stone bridge high across the river\'s canyon, trails winding up to it. How high')
    w('\t// each cell is, is in the layout\'s heights: its floor at 0, as the Caverns\' start is.')
    w('\t// It isn\'t safe (Maynard, 12-11): the creepers come out, and the Caverns\' enemies can.')
    w('\t// It\'s under the sky: the time of day lights it (Maynard, 12-29: environs.json5\'s "day").')
    w('\t"daylight":true,')
    w('\t// Veins of ore in the mountains, each coming out at their foot (Maynard, 12-29: see Veins.js)')
    w('\t"veins":{"count":[4, 6], "in":"mountain", "kinds":{"iron_vein":3, "copper_vein":2, "tin_vein":2, "zinc_vein":1, "lead_vein":1}},')
    w('\t"tileGenerator":{')
    w('\t\t"type":"layout", "baseSolid":"earth", "bottom":%g, "ceiling":%g,' % (math.floor(base - 4), math.ceil(top + 1)))
    w('\t\t// The river: from its spring in the canyon, winding through the valley, through the')
    w('\t\t// lake, over the edge of the chasm. Its middle is a deep channel (its edges\' depth,')
    w('\t\t// less what it\'s cut below them, stands in it), and so is the lake. The brook\'s a fork')
    w('\t\t// of it, from the rapids into the cave mouth\'s drain (its spring\'s rate and its buffer')
    w('\t\t// what the river\'s and the brook\'s were, 4,000 and 800, 5,000 L and 1,000 L; its drain')
    w('\t\t// takes less than the river spills into the brook, so the brook stays full, as high as')
    w('\t\t// the lowest of the river\'s side by its head)')
    w('\t\t"streams":[')
    w('\t\t\t{"name":"river", "liquid":"water", "buffer":6000000, "rate":4800, "drainRate":300, "depth":0.8, "slope":1.5}')
    w('\t\t],')
    w('\t\t"layout":{')
    w('\t\t\t"outside":{"wall":"mountain"},')
    w('\t\t\t"legend":{')
    for i, ch in enumerate(order):
        entry, note = legend[ch]
        w('\t\t\t\t// %s' % note)
        w('\t\t\t\t%s:%s%s' % (json.dumps(ch), js(entry), ',' if i < len(order) - 1 else ''))
    w('\t\t\t},')
    w('\t\t\t"rows":[')
    for i, row in enumerate(rows):
        w('\t\t\t\t%s%s' % (json.dumps(row.rstrip()), ',' if i < len(rows) - 1 else ''))
    w('\t\t\t],')
    w('\t\t\t// How high each cell is: a digit (0-9, a-z, A-Z), %g m a step, over %g m' % (STEP, base))
    w('\t\t\t"heights":{"step":%g, "base":%g, "rows":[' % (STEP, base))
    for i, row in enumerate(hrows):
        w('\t\t\t\t%s%s' % (json.dumps(row.rstrip()), ',' if i < len(hrows) - 1 else ''))
    w('\t\t\t]}')
    w('\t\t}')
    w('\t},')
    w('\t"spawnGenerator":{"type":"none"},')
    w('\t"enemyAI":{"type":"squad"},')
    w('\t// The cave mouth: a level bridge, 2 long, its face south, to the Caverns\' entrance, at')
    w('\t// the end of a long winding tunnel from their start cavern')
    w('\t"bridges":[')
    w('\t\t{"id":"cave_mouth", "at":{"place":"cave_mouth"}, "length":2, "whole":true, "dir":"e", "face":"se", "to":{"map":"caverns_1", "place":"entrance"}},')
    w('\t\t// (Maynard, 12-20: at the foot of the stair by the %s, behind its door, the undercroft, its' % stair['by'])
    w('\t\t// floor %g m up, as the door\'s)' % written(stair['door']))
    w('\t\t// (Its row "se": a step along the stair, into it, goes through its face\'s edge that has a')
    w('\t\t// partner: see js/hc/model/Bridges.js)')
    w('\t\t{"id":"undercroft", "at":{"place":"undercroft"}, "length":1, "dir":"se", "face":"%s", "to":{"map":"undercroft", "place":"stair"}}' % stair['face'])
    w('\t],')
    w('\t// (Maynard, 12-11: found once you\'ve seen it)')
    w('\t"goals":[')
    w('\t\t{')
    w('\t\t\t"id":"find_cave_entrance",')
    w('\t\t\t"name":"Find the cave entrance",')
    w('\t\t\t"description":"Far north of town, a cave leads down into the dark. Find your way there and deal with what is emerging from it.",')
    w('\t\t\t"expression":"bridgeFound(\'cave_mouth\')",')
    w('\t\t\t"lockOnSuccess":true,')
    w('\t\t\t"xp":25')
    w('\t\t}')
    w('\t]')
    w('}')
    open(out, 'w').write('\n'.join(lines) + '\n')
    for row in rows:
        print(row)


def seg(px, py, a, b):
    (ax, ay), (bx, by) = a, b
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy), t


def brook_line_index(x, y, line):
    best = min(range(len(line) - 1), key=lambda i: seg(x, y, line[i], line[i + 1])[0])
    return best


if __name__ == '__main__':
    main(sys.argv[1])
