"""Makes data/gamemap/town.json5: the town, laid out by hand (the "layout" tile generator),
from shapes worked out here: the mountains round its edge, the cliffs up to them, the forest,
the town's buildings and paths, the river (from a notch in the mountains, through the town,
to the chasm), its bridge, the ravine up to the cave mouth and the brook down it. Rows are
offset rows of pointy-top hexes, odd rows indented (see
js/hc/model/map/tile/LayoutTileGenerator.js). It comes out the same each time (its noise
is seeded), so a change to a shape here changes only what it touches; or the file can be
edited by hand. Prints the rows, to look at.

Run: python3 tools/town.py data/gamemap/town.json5"""
import math, random, sys, json

W, H = 70, 60
SQ = math.sqrt(3) / 2
rng = random.Random(20261210)


def world(r, c):
    return c + 0.5 * (r & 1), r * SQ


HY = (H - 1) * SQ
CENTER = (35.0, 26.0)

# ---- Smooth value noise ----
GRID = {}


def lattice(i, j, salt):
    k = (i, j, salt)
    if k not in GRID:
        GRID[k] = rng.uniform(-1, 1)
    return GRID[k]


def noise(x, y, scale, salt=0):
    x, y = x / scale, y / scale
    i, j = math.floor(x), math.floor(y)
    fx, fy = x - i, y - j
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = lattice(i, j, salt) + (lattice(i + 1, j, salt) - lattice(i, j, salt)) * sx
    b = lattice(i, j + 1, salt) + (lattice(i + 1, j + 1, salt) - lattice(i, j + 1, salt)) * sx
    return a + (b - a) * sy


def seg_dist(p, a, b):
    (px, py), (ax, ay), (bx, by) = p, a, b
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy), t


def poly_dist(p, pts):
    """(distance, index along: segment + t) to polyline pts."""
    best = (1e9, 0)
    for i in range(len(pts) - 1):
        d, t = seg_dist(p, pts[i], pts[i + 1])
        if d < best[0]:
            best = (d, i + t)
    return best


# ---- The shapes ----
# The river: from a notch in the mountains (north) down the cliffs, through the town, out
# through a valley in the cliffs to the chasm (south-east, against the mountains)
RIVER = [(17, -2), (18, 3), (20, 8), (23, 13), (26, 17), (29, 20), (32, 23), (35, 26.5),
         (38, 30), (42, 33), (47, 35.5), (52, 38), (56, 41), (59, 43.5)]
TOWN_AT = 7  # (its point in the town)
CHASM = (61.5, 45.5)
# The ravine up to the cave: its floor falls from the forest to the cave mouth
RAVINE_X = 37.5
RAVINE_TOP, RAVINE_FOOT = 3.4, 17.0
# The cave mouth: a level bridge, 8 long, along row MOUTH_ROW, its south face onto the ravine
MOUTH_ROW, MOUTH_COL = 3, 33
MOUTH_LEN = 8
# The brook: off the river at the foot of the cliffs, east to the ravine, up it (down, as the
# water goes) to the cave mouth
BROOK = [(26.6, 18.2), (30, 18.2), (34, 17.5), (37, 15), (38.2, 11), (38.4, 7), (38.2, 4.3)]


def edge_dist(x, y):
    return min(x + 0.5, W - 0.5 - x, y + SQ, HY + SQ - y)


# Cliff tiers (meters), from the forest up to the mountains: profile A, steady; B, a flat spot
# and then a climb of 4 or 5 m
PROFILE_A = [1.7, 2.4, 3.1, 3.8, 4.5, 5.2, 6.0, 6.8]
PROFILE_B = [1.7, 2.4, 3.0, 3.0, 7.4, 7.9, 8.3, 8.6]
CEILING = 10

cells = {}  # (r, c) -> dict


def classify():
    for r in range(H):
        for c in range(W):
            x, y = world(r, c)
            de = edge_dist(x, y) + 1.6 * noise(x, y, 7)
            dr, along = poly_dist((x, y), RIVER)
            dch = math.hypot(x - CHASM[0], y - CHASM[1])
            cell = {'x': x, 'y': y}
            # (The valley the river leaves the town by, through the cliffs)
            valley = along >= TOWN_AT and dr < 5.5 + 1.2 * noise(x, y, 4, 3)
            ravine = abs(x - RAVINE_X - 1.5 * noise(x, y, 6, 5)) < 5 + 2.5 * (y - RAVINE_TOP) / (RAVINE_FOOT - RAVINE_TOP) \
                and RAVINE_TOP <= y < RAVINE_FOOT + 2
            chasm = dch < 5.2 + 2.2 * noise(x, y, 2.2, 7) + 0.8 * noise(x, y, 1.1, 8)
            if de < 2.5 and not (chasm and de > 1.2):
                cell['kind'] = 'mountain'
            elif chasm:
                cell['kind'] = 'chasm'
            elif ravine and r > MOUTH_ROW:
                cell['kind'] = 'ravine'
                t = max(0.0, min(1.0, (y - RAVINE_TOP) / (RAVINE_FOOT - RAVINE_TOP)))
                cell['height'] = round(t * 5) / 5  # (0 at the mouth, 1 at its foot)
            elif de < 10.5 and not valley:
                k = min(7, max(0, int(10.5 - de)))
                prof = PROFILE_B if noise(x, y, 9, 11) > 0.3 and abs(x - RAVINE_X) > 9 and dr > 7 else PROFILE_A
                cell['kind'] = 'cliff'
                cell['tier'] = (prof is PROFILE_B, k)
                cell['height'] = prof[k]
            elif de < 18.5 + 1.5 * noise(x, y, 5, 13):
                cell['kind'] = 'forest'
                cell['height'] = 1.0
            else:
                cell['kind'] = 'meadow'
                cell['height'] = 1.0
            # The river: wider in the lowlands, narrow down the cliffs and in the notch
            if cell['kind'] != 'chasm':
                low = cell['kind'] in ('forest', 'meadow', 'ravine') or along >= TOWN_AT
                half = 2.6 if low else 1.5 if cell['kind'] == 'cliff' else 1.1
                if dr < half + 0.3 * noise(x, y, 3, 17) and (cell['kind'] != 'mountain' or along < 1.2):
                    if cell['kind'] == 'mountain':
                        cell['height'] = 7.4
                    cell['river'] = True
            cells[(r, c)] = cell


def neighbors(r, c):
    odd = r & 1
    for dr, dc in ([(0, -1), (0, 1), (-1, -1 + odd), (-1, odd), (1, -1 + odd), (1, odd)]):
        if (r + dr, c + dc) in cells:
            yield (r + dr, c + dc)


def lay_river():
    river = [k for k, v in cells.items() if v.get('river')]
    for k in river:
        v = cells[k]
        if v['kind'] == 'mountain':
            v['kind'] = 'notch'
        # (Springs: in the notch, at its top)
        if v['kind'] == 'notch' and v['y'] < 0.5:
            v['spring'] = True
    chasm = {k for k, v in cells.items() if v['kind'] == 'chasm'}
    # (Its lip: within two cells of the chasm, shallow)
    for k in river:
        x, y = cells[k]['x'], cells[k]['y']
        if any(math.hypot(x - cells[q]['x'], y - cells[q]['y']) < 2.2 for q in chasm):
            cells[k]['lip'] = True


def axis_cells(r, c, d):
    """The cells from (r, c) along axial direction d, one way."""
    # (offset -> axial)
    q, s = c - (r - (r & 1)) // 2, r
    dq, ds = [(1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)][d]
    while True:
        q, s = q + dq, s + ds
        rr, cc = s, q + (s - (s & 1)) // 2
        if (rr, cc) not in cells:
            return
        yield (rr, cc)


def lay_bridge():
    # Across the river in the town: from the cell of its line nearest its town point, the
    # way across it that's shortest
    px, py = RIVER[TOWN_AT]
    start = min((k for k, v in cells.items() if v.get('river')), key=lambda k: math.hypot(cells[k]['x'] - px, cells[k]['y'] - py))
    best = None
    for d in range(3):
        row = [start]
        ends = []
        for dd in (d, d + 3):
            for k in axis_cells(*start, dd):
                if not cells[k].get('river'):
                    ends.append(k)
                    break
                row.append(k)
        if len(ends) == 2 and (best is None or len(row) < len(best[0])):
            best = (row, ends)
    row, ends = best
    for k in row:
        cells[k]['bridge'] = True
    return ends


def building(r0, c0, h, w, door, inside=()):
    """A building: a ring of raised stone, its floor inside, a doorway at door (an offset
    cell of its ring), and what's inside ((r, c, legend char))."""
    keys = [(r, c) for r in range(r0, r0 + h) for c in range(c0, c0 + w)]
    for k in keys:
        if k not in cells:
            return False
        v = cells[k]
        if v.get('river') or v['kind'] not in ('meadow', 'forest') or v.get('used'):
            return False
        # (A cell clear of the river, round it)
        if any(cells[n].get('river') or cells[n].get('used') for n in neighbors(*k)):
            return False
    for r, c in keys:
        v = cells[(r, c)]
        v['used'] = True
        edge = r in (r0, r0 + h - 1) or c in (c0, c0 + w - 1)
        v['char'] = '#' if edge else '_'
    cells[door]['char'] = '_'
    for r, c, ch in inside:
        cells[(r, c)]['char'] = ch
    # (Clear round it, for a path)
    for k in keys:
        for n in neighbors(*k):
            cells[n]['clear'] = True
    return door


def lay_town(bridge_ends):
    doors = []
    # The general store, where you start: west of the river, near the bridge
    def place(cx, cy, h, w, inside_fn, door_side='s'):
        # (Tries spots near (cx, cy), nearest first)
        spots = sorted(((r, c) for r in range(H) for c in range(W)),
                       key=lambda k: math.hypot(world(*k)[0] - cx, world(*k)[1] - cy))
        for r0, c0 in spots[:300]:
            door = (r0 + h - 1, c0 + w // 2) if door_side == 's' else (r0, c0 + w // 2)
            got = building(r0, c0, h, w, door, inside_fn(r0, c0))
            if got:
                doors.append(got)
                return (r0, c0)
        print('no room for a building near', cx, cy, file=sys.stderr)
        return None

    store = place(27, 27, 5, 7, lambda r0, c0: [(r0 + 1, c0 + 3, 'C'), (r0 + 2, c0 + 3, '@')])
    place(44, 27, 5, 6, lambda r0, c0: [(r0 + 1, c0 + 2, 'F')])             # the smithy
    place(33, 34, 4, 5, lambda r0, c0: [(r0 + 1, c0 + 2, 'O')])             # the shrine
    for cx, cy in [(25, 33), (30, 21), (41, 21), (46, 33), (38, 38), (22, 26)]:  # houses
        place(cx, cy, 4, 5, lambda r0, c0: [])
    # Paths: from each doorway to the nearer end of the bridge
    for door in doors:
        dx, dy = world(*door)
        dy += SQ  # (from in front of it)
        end = min(bridge_ends, key=lambda k: math.hypot(world(*k)[0] - dx, world(*k)[1] - dy))
        ex, ey = world(*end)
        for k, v in cells.items():
            if v.get('used') or v.get('river') or v['kind'] not in ('meadow', 'forest'):
                continue
            d, _ = seg_dist((v['x'], v['y']), (dx, dy), (ex, ey))
            if d < 0.75:
                v['path'] = True
    for k in bridge_ends:
        cells[k]['path'] = True
    return store


def lay_brook():
    for k, v in cells.items():
        if v.get('river') or v['kind'] not in ('forest', 'meadow', 'ravine'):
            continue
        d, along = poly_dist((v['x'], v['y']), BROOK)
        if d < 0.62:
            v['brook'] = along
    brook = sorted((k for k, v in cells.items() if 'brook' in v), key=lambda k: cells[k]['brook'])
    # (Its head, by the river, a spring; its foot, by the cave mouth, a drain)
    head = next(k for k in brook if any(cells[n].get('river') for n in neighbors(*k)))
    cells[head]['brook_spring'] = True
    cells[brook[-1]]['drain'] = True


def lay_mouth():
    for c in range(MOUTH_COL, MOUTH_COL + MOUTH_LEN):
        v = cells[(MOUTH_ROW, c)]
        v['kind'] = 'mouth'
        v['char'] = '=' if c == MOUTH_COL else 'M'
    # (In front of it, the ravine's floor, at 0: no trees)
    for c in range(MOUTH_COL - 1, MOUTH_COL + MOUTH_LEN + 1):
        for r in (MOUTH_ROW + 1, MOUTH_ROW + 2):
            v = cells[(r, c)]
            if v['kind'] in ('mountain', 'cliff'):
                v['kind'] = 'ravine'
                v['height'] = 0
            v['clear'] = True


# ---- The legend ----
LEGEND = {
    'M': ({'wall': 'mountain'}, 'the mountains: nothing breaks them'),
    '=': ({'place': 'cave_mouth', 'height': 0}, 'the cave mouth: a level bridge to the Caverns, 8 long, along its row'),
    '.': ({'height': 1}, 'open ground'),
    ',': ({'solid': 'stone_wall', 'height': 1}, 'a path, of stone'),
    't': ({'height': 1, 'fixture': 'tree', 'chance': 8}, 'meadow, a tree here and there'),
    'T': ({'height': 1, 'fixture': 'tree', 'chance': 45}, 'the forest'),
    '#': ({'solid': 'stone_wall', 'height': 3.5}, 'a building\'s walls, 2.5 m high'),
    '_': ({'solid': 'stone_wall', 'height': 1}, 'a building\'s floor'),
    '@': ({'start': True, 'solid': 'stone_wall', 'height': 1}, 'where you start, at the store\'s counter'),
    'C': ({'solid': 'stone_wall', 'height': 1, 'fixture': 'store_counter', 'chance': 100}, 'the general store\'s counter'),
    'F': ({'solid': 'stone_wall', 'height': 1, 'fixture': 'forge', 'chance': 100}, 'the smithy\'s forge'),
    'O': ({'solid': 'stone_wall', 'height': 1, 'fixture': 'font', 'chance': 100}, 'the shrine\'s font'),
    'X': ({'hole': 'chasm', 'stream': 'river'}, 'the chasm: where the river runs out'),
    'r': ({'stream': 'river', 'height': 1}, 'the river'),
    'L': ({'stream': 'river', 'height': 1, 'depth': 0.3}, 'the river\'s lip, by the chasm: shallow, it holds the river deep'),
    '^': ({'stream': 'river', 'height': 1, 'bridge': 'wooden_bridge'}, 'the bridge'),
    'S': ({'stream': 'river', 'height': 7.4, 'spring': True}, 'the river\'s springs, in the notch'),
    'N': ({'stream': 'river', 'height': 7.4}, 'the river in the notch'),
    '!': ({'stream': 'river', 'height': 1, 'depth': 0.15, 'spring': True}, 'the brook\'s head, a spring, by the river'),
    '%': ({'stream': 'river', 'height': 0, 'depth': 0.3, 'drain': True}, 'the brook\'s foot, by the cave mouth: a drain'),
}
TIER_CHARS = {(False, k): 'abcdefgh'[k] for k in range(8)}
TIER_CHARS.update({(True, k): 'ijkmopqs'[k] for k in range(8)})
RIVER_TIER = 'ABDEGHIJ'  # (the river down the cliff tiers, profile A)
RAVINE = 'uvxyzV'        # (the ravine's floor, 0 to 1 m)
BROOK_RAVINE = '012345'  # (the brook down the ravine, 0 to 1 m)


def cell_char(v):
    if 'char' in v and v['char'] not in ('#', '_') or v.get('char') in ('#', '_'):
        return v['char']
    k = v['kind']
    if k == 'mountain':
        return 'M'
    if k == 'chasm':
        return 'X'
    if 'brook' in v:
        if v.get('brook_spring'):
            return '!'
        if v.get('drain'):
            return '%'
        if k == 'ravine':
            return BROOK_RAVINE[round(v['height'] * 5)]
        return 'w'
    if v.get('river'):
        if v.get('bridge'):
            return '^'
        if k == 'notch':
            return 'S' if v.get('spring') else 'N'
        if k == 'cliff' and not v['tier'][0]:
            return RIVER_TIER[v['tier'][1]]
        return 'L' if v.get('lip') else 'r'
    if v.get('path'):
        return ','
    if k == 'ravine':
        return RAVINE[round(v['height'] * 5)]
    if k == 'cliff':
        return TIER_CHARS[v['tier']]
    if k == 'forest':
        return '.' if v.get('clear') else 'T'
    return '.' if v.get('clear') or v.get('used') else 't'


def main(out):
    classify()
    lay_river()
    ends = lay_bridge()
    lay_mouth()
    lay_brook()
    lay_town(ends)
    legend = dict(LEGEND)

    def add(ch, v):
        assert ch not in legend, 'two entries for ' + ch
        legend[ch] = v
    for (b, k), ch in TIER_CHARS.items():
        add(ch, ({'solid': 'stone_wall', 'height': (PROFILE_B if b else PROFILE_A)[k], 'jitter': 0.1},
                      'the cliffs, %s tier %d' % ('B' if b else 'A', k + 1)))
    for k, ch in enumerate(RIVER_TIER):
        add(ch, ({'stream': 'river', 'height': PROFILE_A[k]}, 'the river down the cliffs, tier %d' % (k + 1)))
    for i, ch in enumerate(RAVINE):
        add(ch, ({'height': i / 5}, 'the ravine\'s floor, %g m' % (i / 5)))
    for i, ch in enumerate(BROOK_RAVINE):
        add(ch, ({'stream': 'river', 'height': i / 5, 'depth': 0.4}, 'the brook down the ravine, %g m' % (i / 5)))
    add('w', ({'stream': 'river', 'height': 1, 'depth': 0.4}, 'the brook'))
    rows = []
    used = set()
    for r in range(H):
        chars = [cell_char(cells[(r, c)]) for c in range(W)]
        used.update(chars)
        rows.append((' ' if r & 1 else '') + ' '.join(chars))
    missing = used - set(legend)
    assert not missing, missing
    assert sum(ch == '@' for row in rows for ch in row) == 1

    def js(v):
        return json.dumps(v, separators=(', ', ':')).replace('{"', '{"').replace(', "', ', "')

    order = [ch for ch in legend if ch in used]
    lines = []
    w = lines.append
    w('{')
    w('\t// The town: where a game starts, beside the mountains where the caves begin. Laid out')
    w('\t// by hand (see js/hc/model/map/tile/LayoutTileGenerator.js), made by tools/town.py from')
    w('\t// the shapes of its parts (see claude/town-design.md in the project): the town on level')
    w('\t// ground, the river through it, a forest round it, granite cliffs up to the mountains,')
    w('\t// the river down from a notch in them and out at the chasm, and the cave mouth, with')
    w('\t// a brook running into it.')
    w('\t// No enemy comes into it (see js/hc/model/GameMap.js: safe).')
    w('\t"safe":true,')
    w('\t"tileGenerator":{')
    w('\t\t"type":"layout", "baseSolid":"earth", "ceiling":%d,' % CEILING)
    w('\t\t// The river: from its springs in the notch, through the town, over its lip into the')
    w('\t\t// chasm; and the brook, off it at its head, into the cave mouth\'s drain')
    w('\t\t"streams":[{"name":"river", "liquid":"water", "buffer":2000000, "rate":600, "depth":1.5, "slope":0.6}],')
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
    w('\t\t\t]')
    w('\t\t}')
    w('\t},')
    w('\t"spawnGenerator":{"type":"none"},')
    w('\t"enemyAI":{"type":"squad"},')
    w('\t// The cave mouth: a level bridge, 8 long, its face south onto the ravine, to the')
    w('\t// Caverns\' entrance, off their start cavern')
    w('\t"bridges":[')
    w('\t\t{"id":"cave_mouth", "at":{"place":"cave_mouth"}, "length":%d, "dir":"e", "face":"se", "to":{"map":"caverns", "place":"entrance"}}' % MOUTH_LEN)
    w('\t]')
    w('}')
    open(out, 'w').write('\n'.join(lines) + '\n')
    # (A picture, to look at)
    for row in rows:
        print(row)


if __name__ == '__main__':
    main(sys.argv[1])
