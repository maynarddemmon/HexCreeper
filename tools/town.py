"""Makes data/gamemap/town.json5: the town, laid out by hand (the "layout" tile generator),
from shapes worked out here.

    The map is round, the mountains (walls nothing breaks) all round its edge, with ridges
    jutting in, and the ground rising gently from the river to them, rolling a little,
    steepening into rock at their feet. The river comes down from a notch in the mountains
    in the north, winds through the middle of the map, deep in its channel, and pours
    into a chasm against the mountains in the south-east, faster and steeper at the end.
    The town is beside it, with a bridge across: its buildings (the store, where you
    start, a smithy, a shrine and houses) have doors, and dirt paths join them, the
    bridge, and the cave mouth in the mountains near where the river comes down. A brook
    forks off the river and runs into the cave mouth. Trees cover the ground away from
    the town, part way up the mountains.

Maynard's edits to the file it made (EDITS: the cave mouth higher up, with a path to it,
paths straightened and one added, trees thinned) are laid over its rows, so it makes the
file as he left it.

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
HEIGHT_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
rng = random.Random(20261210)


# Maynard's edits to the file it made (12-11), laid over its rows: (row, column, character)
# for each cell, in groups. Keep them when the shapes change; drop one that no longer fits.
EDITS = [
    ('The cave mouth, moved up into the mountains, and a path winding up to it through the rock', [
        (3, 55, '='), (4, 55, ','), (4, 56, ','), (5, 53, ','), (5, 54, ','), (5, 56, ','), (5, 57, ','), (5, 58, ','),
        (6, 53, ','), (6, 59, ','), (7, 53, ','), (7, 55, 'g'), (7, 59, ','), (8, 54, ','), (8, 60, ','), (9, 58, ','),
        (9, 59, ','), (12, 53, 'G')
    ]),
    ('The paths through the forest, straightened here and there', [
        (23, 45, 'T'), (24, 46, ','), (29, 42, 'T'), (34, 46, ','), (34, 47, 'T'), (35, 46, ','), (37, 52, 'T'), (38, 52, ','),
        (41, 55, ','), (42, 55, 't'), (42, 56, ',')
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
        (42, 58, 't'), (43, 57, 't'), (43, 58, 't'), (49, 29, 't'), (49, 63, 't'), (50, 30, 't'), (50, 64, 't'), (50, 65, 't'),
        (51, 64, 't'), (51, 65, 't'), (52, 64, 't'), (52, 65, 't'), (56, 28, 't'), (57, 28, 't'), (58, 64, 't'), (59, 63, 't'),
        (69, 30, 't'), (71, 31, 't'), (77, 55, 't'), (77, 56, 't')
    ])
]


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


def river_line():
    """The river's line, [(x, y)], from the notch to the chasm: winding, through the town."""
    s = at_angle(SOURCE_ANGLE, rim(SOURCE_ANGLE) + 3)
    e = at_angle(CHASM_ANGLE, rim(CHASM_ANGLE) - 3)
    keys = [s, at_angle(SOURCE_ANGLE, rim(SOURCE_ANGLE) - 9)] + \
        [(CENTER[0] + dx, CENTER[1] + dy) for dx, dy in [(-13, -21), (-3, -17), (4, -11), (-8, -5), (-3, 4), (8, 0), (12, 8), (19, 12)]] + [e]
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


def river_near(x, y):
    """(distance to the river's line, how far along it the nearest point is)."""
    best = (1e9, 0.0)
    for i in range(0, len(RIVER), 2):
        d = math.dist((x, y), RIVER[i])
        if d < best[0]:
            best = (d, LENGTHS[i])
    return best


MOUNTAIN_RUN = 15.0   # how far along it the river comes down the mountains
FALL_RUN = 9.0        # how far before the chasm it steepens


def bank(t):
    """How high the river's banks are, t along it (meters, before the shift: see main)."""
    if t < MOUNTAIN_RUN:
        return 1.2 + (MOUNTAIN_RUN - t) * 0.38          # rapids, down from the notch
    end = RIVER_LEN - FALL_RUN
    if t < end:
        return 1.2 - 3.4 * (t - MOUNTAIN_RUN) / (end - MOUNTAIN_RUN)   # gently, through the middle
    return -2.2 - (t - end) * 0.14                       # faster, to the chasm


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
            # (Near the river where it comes down, and the cave, the mountains open)
            notch = t < MOUNTAIN_RUN + 2 and dr < 2.0 + 0.5 * (MOUNTAIN_RUN - t) / MOUNTAIN_RUN
            cave = math.dist((x, y), (fx, fy))
            wall = d > rd and not notch
            # The ground: the river's bank, rising away from it and rolling, steepening at
            # the mountains' foot, the ridges higher
            foot = smooth((d - (rd - 11)) / 11)
            open_ = smooth((dr - 2.5) / 6) * smooth((cave - 3) / 7)
            h = (bank(t) + 0.4 + max(0, 0.06 * max(0, dr - 1.5) + 0.9 * noise(x, y, 9, 3) * min(1, dr / 6))
                 + 7.0 * foot ** 1.6 * open_
                 + ridge * open_)
            cell.update(h=h, wall=wall or (spine and open_ > 0.5),
                        rock=foot > 0.45 or ridge > 0.9, slope_trees=foot < 0.8 and ridge < 2.0)
            # The river: three across, its middle deep
            cell['river'] = dr < 1.45 and not (wall and not notch)
            cell['middle'] = dr < 0.55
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
            v['h'] = bank(v['t'])
        if v.get('cove'):
            v['h'] = cove_h
    for k, v in cells.items():
        if v['river']:
            for n in neighbors(*k):
                w = cells[n]
                if not (w['river'] or w['wall'] or w.get('chasm')):
                    w['h'] = max(w['h'], v['h'] + 0.6)

    # The brook: off the river where it's come down, to the cave mouth's drain
    start_t = 3.5
    bi = min(range(len(RIVER)), key=lambda i: abs(LENGTHS[i] - start_t))
    bx, by = RIVER[bi]
    brook_line = [(bx, by), ((bx + fx) / 2 + 1.5, (by + fy) / 2 + 1.5), (fx, fy + 0.9)]
    brook = []
    for (r, c), v in cells.items():
        if v['river'] or v['wall'] or v.get('chasm') or (r, c) in front:
            continue
        best = min(seg(v['x'], v['y'], brook_line[i], brook_line[i + 1]) for i in range(len(brook_line) - 1))
        if best[0] < 0.6:
            brook.append(((r, c), best[1] + brook_line_index(v['x'], v['y'], brook_line)))
    brook.sort(key=lambda b: b[1])
    # (Its head a cell back from the river, so it doesn't pour into it)
    while brook and any(cells[n]['river'] for n in neighbors(*brook[0][0])):
        brook.pop(0)
    head_h = bank(start_t) + 0.45
    for i, ((r, c), _) in enumerate(brook):
        v = cells[(r, c)]
        f = i / max(1, len(brook) - 1)
        v['brook'] = True
        v['h'] = head_h + (cove_h + 0.3 - head_h) * f
        # (Its banks no lower than it)
        for n in neighbors(r, c):
            w = cells[n]
            if not (w['river'] or w['wall'] or w.get('chasm') or w.get('brook')):
                w['h'] = max(w['h'], v['h'] + 0.1)
    if brook:
        cells[brook[0][0]]['brook_head'] = True
        cells[brook[-1][0]]['drain'] = True

    # The town: its buildings, each level, a door in its south wall
    buildings = []

    def place(cx, cy, h, w, inside, name):
        spots = sorted(((r, c) for r in range(H) for c in range(W)),
                       key=lambda k: math.dist(world(*k), (cx, cy)))
        for r0, c0 in spots[:400]:
            keys = [(r, c) for r in range(r0, r0 + h) for c in range(c0, c0 + w)]
            if any(k not in cells for k in keys):
                continue
            bad = any(cells[k]['river'] or cells[k]['wall'] or cells[k].get('used') or cells[k].get('brook') or
                      cells[k].get('chasm') for k in keys)
            bad = bad or any(cells[n]['river'] or cells[n].get('used') for k in keys for n in neighbors(*k))
            hs = [cells[k]['h'] for k in keys]
            if bad or max(hs) - min(hs) > 1.0:
                continue
            level = sum(hs) / len(hs)
            door = (r0 + h - 1, c0 + w // 2)
            # (Its door onto ground a step from its floor at most, away from the river)
            fr = (door[0] + 1, door[1])
            if fr not in cells or cells[fr]['river'] or any(cells[n]['river'] or cells[n].get('bridge') for n in neighbors(*fr)) or \
                    sum(1 for n in neighbors(*fr) if n not in keys and abs(cells[n]['h'] - level) <= 0.4) < 2:
                continue
            for k in keys:
                v = cells[k]
                v['used'] = True
                v['h'] = level
                edge = k[0] in (r0, r0 + h - 1) or k[1] in (c0, c0 + w - 1)
                v['char'] = '#' if edge else '_'
            cells[door]['char'] = 'D'
            for (r, c, ch) in inside(r0, c0):
                cells[(r, c)]['char'] = ch
            for k in keys:
                for n in neighbors(*k):
                    cells[n]['clear'] = True
            # (In front of the door, level with it)
            fr = (door[0] + 1, door[1])
            cells[fr]['h'] = level
            buildings.append({'name': name, 'door': door, 'front': fr})
            return True
        print('no room for', name, 'near', cx, cy, file=sys.stderr)
        return False

    tx, ty = TOWN
    place(tx - 6, ty - 3, 5, 7, lambda r0, c0: [(r0 + 1, c0 + 3, 'C'), (r0 + 2, c0 + 3, '@')], 'store')
    place(tx + 8, ty - 4, 5, 6, lambda r0, c0: [(r0 + 1, c0 + 2, 'F')], 'smithy')
    place(tx - 2, ty + 6, 4, 5, lambda r0, c0: [(r0 + 1, c0 + 2, 'O')], 'shrine')
    for i, (hx, hy) in enumerate([(tx - 12, ty + 2), (tx - 9, ty - 10), (tx + 2, ty - 12), (tx + 11, ty + 5),
                                  (tx + 6, ty + 11), (tx - 8, ty + 10), (tx + 13, ty - 9), (tx - 14, ty - 5)]):
        place(hx, hy, 4, 5, lambda r0, c0: [], 'house %d' % (i + 1))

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
        mids = sorted((k for k, v in cells.items() if v['middle'] and v['river'] and not v.get('bridge')),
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
        return 1 + 6 * rise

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
    fronts = [bld['front'] for bld in buildings] + [mouth_front]
    # (A bridge more for each that can't reach one)
    for f in fronts:
        dist, _ = reach(f)
        if not any(e in dist for b in bridges for e in b):
            if not make_bridge(world(*f)):
                print('no bridge for', f, file=sys.stderr)
    # (Joined: the cheapest routes between them, as a tree spanning them all)
    nodes = fronts + [e for b in bridges for e in b]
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
        if v['river']:
            if v.get('bridge'):
                return '~' if v['middle'] else '^'
            if v['t'] < 1.2 and v['middle']:
                return 'S'
            return 'q' if v['middle'] else 'r'
        if v.get('brook'):
            return '!' if v.get('brook_head') else '%' if v.get('drain') else 'w'
        if v.get('path'):
            return ','
        town = math.dist((v['x'], v['y']), TOWN)
        rel = v['h'] - bank(v['t'])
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
        'M': ({'wall': 'mountain'}, 'the mountains: nothing breaks them'),
        '=': ({'place': 'cave_mouth'}, 'the cave mouth: a level bridge to the Caverns, 2 long, along its row'),
        '.': ({}, 'open ground'),
        't': ({'fixture': 'tree', 'chance': 10}, 'meadow, a tree here and there'),
        'T': ({'fixture': 'tree', 'chance': 50}, 'the forest'),
        'g': ({'solid': 'stone_wall'}, 'rock, the mountains\' feet and the ridges'),
        'G': ({'solid': 'stone_wall', 'fixture': 'tree', 'chance': 30}, 'rock with trees, part way up'),
        ',': ({'solid': 'path'}, 'a dirt path'),
        '#': ({'solid': 'town_wall', 'height': 2.5}, 'a building\'s walls, 2.5 m high: they can\'t be climbed'),
        '_': ({'solid': 'stone_wall'}, 'a building\'s floor'),
        'D': ({'solid': 'stone_wall', 'fixture': 'town_door', 'chance': 100, 'facing': 2}, 'a building\'s door, in its south wall'),
        '@': ({'start': True, 'solid': 'stone_wall'}, 'where you start, at the store\'s counter'),
        'C': ({'solid': 'stone_wall', 'fixture': 'store_counter', 'chance': 100}, 'the general store\'s counter'),
        'F': ({'solid': 'stone_wall', 'fixture': 'forge', 'chance': 100}, 'the smithy\'s forge'),
        'O': ({'solid': 'stone_wall', 'fixture': 'font', 'chance': 100}, 'the shrine\'s font'),
        'X': ({'hole': 'chasm', 'stream': 'river'}, 'the chasm: where the river runs out'),
        'r': ({'stream': 'river', 'depth': 0.8}, 'the river\'s edges'),
        'q': ({'stream': 'river', 'depth': 2.3}, 'the river\'s deep middle'),
        'S': ({'stream': 'river', 'depth': 0.8, 'spring': True}, 'the river\'s springs, in the notch'),
        '^': ({'stream': 'river', 'depth': 0.8, 'bridge': 'wooden_bridge'}, 'the bridge, over the river\'s edges'),
        '~': ({'stream': 'river', 'depth': 2.3, 'bridge': 'wooden_bridge'}, 'the bridge, over its middle'),
        'w': ({'stream': 'brook', 'depth': 0.4}, 'the brook'),
        '!': ({'stream': 'brook', 'depth': 0.4, 'spring': True}, 'the brook\'s head, a spring, by the river'),
        '%': ({'stream': 'brook', 'depth': 0.4, 'drain': True}, 'the brook\'s foot, by the cave mouth: a drain'),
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
    edits = {(r, c): ch for _, group in EDITS for r, c, ch in group}
    rows, hrows, used = [], [], set()
    for r in range(H):
        cs, hs = [], []
        for c in range(W):
            v = cells[(r, c)]
            ch = edits.get((r, c)) or char(v, (r, c))
            used.add(ch)
            cs.append(ch)
            if ch == 'M':
                hs.append(' ')
            else:
                digit = round((v['h'] - base) / STEP)
                assert 0 <= digit < 62, (r, c, v['h'], base)
                hs.append(HEIGHT_DIGITS[digit])
        rows.append((' ' if r & 1 else '') + ' '.join(cs))
        hrows.append((' ' if r & 1 else '') + ' '.join(hs))
    missing = used - set(legend)
    assert not missing, missing
    assert sum(row.count('@') for row in rows) == 1
    top = max(v['h'] for v in cells.values() if not v['wall'])

    def js(v):
        return json.dumps(v, separators=(', ', ':'))

    order = [ch for ch in legend if ch in used]
    lines = []
    w = lines.append
    w('{')
    w('\t// The town: where a game starts, beside the mountains where the caves begin. Laid out')
    w('\t// by hand (see js/hc/model/map/tile/LayoutTileGenerator.js), made by tools/town.py from')
    w('\t// the shapes of its parts (see claude/town-design.md in the project): a round valley')
    w('\t// in the mountains, ridges jutting in, the ground rising from the river to them; the')
    w('\t// river down from a notch in them, winding through it, deep in its channel, and over')
    w('\t// the edge of a chasm; the town beside it, its buildings joined by paths; and the cave')
    w('\t// mouth in the mountains, with a brook running into it. How high each cell is, is in')
    w('\t// the layout\'s heights: its floor at 0, as the Caverns\' start is.')
    w('\t// No enemy comes into it (see js/hc/model/GameMap.js: safe).')
    w('\t"safe":true,')
    w('\t"tileGenerator":{')
    w('\t\t"type":"layout", "baseSolid":"earth", "bottom":%g, "ceiling":%g,' % (math.floor(base - 4), math.ceil(top + 4)))
    w('\t\t// The river: from its spring in the notch, winding through the valley, over the')
    w('\t\t// edge of the chasm. Its middle is a deep channel (its edges\' depth, less what it\'s')
    w('\t\t// cut below them, stands in it). And the brook, beside it at its head, into the cave')
    w('\t\t// mouth\'s drain')
    w('\t\t"streams":[')
    w('\t\t\t{"name":"river", "liquid":"water", "buffer":5000000, "rate":4000, "depth":0.8, "slope":1.5},')
    w('\t\t\t{"name":"brook", "liquid":"water", "buffer":1000000, "rate":800, "drainRate":2000, "depth":0.4}')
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
    w('\t\t{"id":"cave_mouth", "at":{"place":"cave_mouth"}, "length":2, "dir":"e", "face":"se", "to":{"map":"caverns", "place":"entrance"}}')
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
