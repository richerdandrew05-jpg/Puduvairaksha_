"""Step 2. Turn the downloaded data into the small file the site saves on each phone.
python3 build.py <work folder> ../../assets/map-offline.json

Coordinates are whole numbers of 0.00001 degree (about 1 m), each stored as the step from the one before.
Label positions are worked out here, per zoom level, so names never overlap or get cut in the browser.
"""
import collections, json, math, os, re, sys
import pyarrow.parquet as pq, shapely
from shapely.geometry import box
from shapely.ops import linemerge, unary_union

src, out = sys.argv[1], sys.argv[2]
W, S, E, N = 79.735, 11.865, 79.870, 12.030
AREA = box(W, S, E, N)
TOL = 0.000018
M2 = 1.19e10  # square metres in one square degree here

def load(name):
    rows = pq.read_table(os.path.join(src, name + '.parquet')).to_pylist()
    for r, g in zip(rows, shapely.from_wkb([r['geometry'] for r in rows])):
        # OpenStreetMap data only, so the credit on the map stays correct.
        if any(s['dataset'] != 'OpenStreetMap' for s in r['sources'] or []):
            continue
        g = shapely.make_valid(g).intersection(AREA)
        if not g.is_empty:
            yield r, g

ENGLISH = {'புதுச்சேரி கடற்கரை': 'Promenade Beach', 'ஆம்பூர் சாலை': 'Ambour Salai', 'நேரு வீதி': 'Nehru Street'}

def name_of(r):
    n = r.get('names')
    if not n or not n.get('primary'):
        return ''
    n = (dict(n.get('common') or {}).get('en') or n['primary']).strip()
    return ENGLISH.get(n, n)

def parts(g, kind):
    if g.geom_type == kind:
        return [g]
    return [p for c in getattr(g, 'geoms', []) for p in parts(c, kind)]

def enc(coords):
    flat, px, py = [], 0, 0
    for x, y in coords:
        ix, iy = round((x - W) * 1e5), round((y - S) * 1e5)
        if flat and ix == px and iy == py:
            continue
        flat += [ix - px, iy - py]
        px, py = ix, iy
    return flat

# --- areas
AREA_KIND = {
    'farmland': 'farm', 'meadow': 'farm', 'orchard': 'farm', 'farmyard': 'farm',
    'wood': 'green', 'forest': 'green', 'scrub': 'green', 'grassland': 'green', 'heath': 'green', 'grass': 'green',
    'park': 'park', 'garden': 'park', 'village_green': 'park', 'recreation_ground': 'park', 'playground': 'park',
    'pitch': 'pitch', 'stadium': 'pitch', 'track': 'pitch',
    'wetland': 'wet', 'beach': 'sand',
    'school': 'campus', 'college': 'campus', 'university': 'campus', 'hospital': 'hospital',
    'industrial': 'works',
}
WATER = {'ocean', 'sea', 'water', 'pond', 'reservoir', 'river', 'basin', 'lake', 'canal', 'stream', 'drain'}
areas, streams, labels = collections.defaultdict(list), [], []

for r, g in list(load('land_use')) + list(load('land')):
    kind = AREA_KIND.get(r['class'])
    polys = parts(g, 'Polygon')
    if kind and polys:
        areas[kind] += polys
    n = name_of(r)
    if n and polys and r['class'] not in ('residential', 'commercial', 'retail', 'construction', 'greenfield', 'farmland'):
        big = max(polys, key=lambda p: p.area)
        p = big.representative_point()
        labels.append((3, 'poi', n, p.x, p.y, 0, 15 if big.area * M2 > 40000 else 16 if big.area * M2 > 8000 else 17))
for r, g in load('water'):
    polys = parts(g, 'Polygon')
    if polys and r['class'] in WATER:
        areas['water'] += polys
    elif r['class'] in ('river', 'canal', 'stream', 'drain'):
        streams += parts(g, 'LineString')
    n = name_of(r)
    if n and polys and r['class'] not in ('ocean', 'sea'):
        p = max(polys, key=lambda p: p.area).representative_point()
        labels.append((2, 'water', n, p.x, p.y, 0, 14))
labels.append((0, 'water', 'Bay of Bengal', 79.853, 11.925, 0, 12))

poly_out = []
for kind in ['farm', 'green', 'park', 'campus', 'hospital', 'works', 'wet', 'sand', 'pitch', 'water']:
    merged = unary_union([p.buffer(0.00002) for p in areas[kind]]).buffer(-0.00002)
    least = 300 if kind in ('pitch', 'water', 'park') else 1500
    for p in parts(merged.simplify(TOL * 1.5), 'Polygon'):
        if p.area * M2 < least:
            continue
        rings = [p.exterior] + [h for h in p.interiors if shapely.Polygon(h).area * M2 > least]
        poly_out.append([kind, [enc(h.coords) for h in rings]])

# --- roads
RANK = {'motorway': 1, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4, 'unclassified': 5, 'residential': 5,
        'living_street': 5, 'pedestrian': 5, 'service': 6, 'unknown': 6, 'track': 7, 'path': 7, 'footway': 7, 'steps': 7, 'cycleway': 7}
groups = collections.defaultdict(list)
for r, g in load('segment'):
    rank = 8 if r['subtype'] == 'rail' else RANK.get(r['class'])
    if rank:
        groups[(rank, name_of(r))] += parts(g, 'LineString')
line_out = [[9, enc(l.simplify(TOL).coords)] for l in parts(linemerge(streams), 'LineString')]
named = []
for (rank, n), ls in groups.items():
    m = linemerge(ls) if len(ls) > 1 else ls[0]
    for l in parts(m, 'LineString'):
        e = enc(l.simplify(TOL).coords)
        if len(e) >= 4:
            line_out.append([rank, e])
        if n and rank < 7:
            named.append((rank, n, l))
line_out.sort(key=lambda x: -x[0])

# --- place names and landmarks
for r, g in load('division'):
    if r['subtype'] == 'county' or g.geom_type != 'Point':
        continue
    z = {'city': 12, 'town': 13, 'village': 14}.get(r['class'], 14 if r['subtype'] == 'macrohood' else 15)
    labels.append((1, 'place', name_of(r), g.x, g.y, 0, z)) if name_of(r) else None
for r, g in load('infrastructure'):
    n = name_of(r)
    if n and r['class'] in ('bus_station', 'railway_station', 'railway_halt', 'lighthouse', 'pier'):
        p = g.representative_point()
        n = n + ' Railway Station' if r['class'].startswith('railway') and 'tation' not in n else n
        labels.append((1, 'poi', n, p.x, p.y, 0, 14))

# --- choose label positions for each zoom level
def px(x, y, z):
    k = 256 * 2 ** z
    return (x + 180) / 360 * k, (0.5 - math.log(math.tan(math.pi / 4 + math.radians(y) / 2)) / (2 * math.pi)) * k

names, name_ix, label_out = [], {}, {}
def ix(n):
    if n not in name_ix:
        name_ix[n] = len(names); names.append(n)
    return name_ix[n]
def width(n, size):
    return len(n) * size * 0.56 + 4

KINDS = {'place': 0, 'poi': 1, 'water': 2, 'road': 3}
SIZE = {'place': 13, 'poi': 11, 'water': 12, 'road': 11}
for z in range(12, 19):
    taken, grid, res = [], collections.defaultdict(list), []
    def place(cx, cy, w, h, a):
        ca, sa = math.cos(a), math.sin(a)
        poly = shapely.Polygon([(cx + dx * ca - dy * sa, cy + dx * sa + dy * ca) for dx, dy in [(-w/2, -h/2), (w/2, -h/2), (w/2, h/2), (-w/2, h/2)]])
        b = poly.bounds
        cells = [(i, j) for i in range(int(b[0] // 128), int(b[2] // 128) + 1) for j in range(int(b[1] // 128), int(b[3] // 128) + 1)]
        if any(poly.intersects(o) for c in cells for o in grid[c]):
            return False
        for c in cells: grid[c].append(poly)
        return True
    def put(kind, n, x, y, a):
        res.append([KINDS[kind], ix(n), round((x - W) * 1e5), round((y - S) * 1e5)] + ([a] if a else []))
    for _, kind, n, x, y, _a, minz in sorted(labels, key=lambda l: (l[6], l[0])):
        if z >= minz:
            cx, cy = px(x, y, z)
            lines = 2 if len(n) > 16 and ' ' in n else 1
            if place(cx, cy, width(n, SIZE[kind]) / lines + 6, SIZE[kind] * 1.3 * lines + 6, 0):
                put(kind, n, x, y, 0)
    seen = collections.defaultdict(list)
    for rank, n, l in sorted(named, key=lambda r: (r[0], -r[2].length)):
        if z < {1: 13, 2: 13, 3: 14, 4: 15}.get(rank, 16):
            continue
        pts = [px(x, y, z) for x, y in l.coords]
        line = shapely.LineString(pts)
        w = width(n, SIZE['road'])
        if line.length < w:
            continue
        step, d = max(w, 40), w / 2
        while d <= line.length - w / 2:
            a, b, mid = line.interpolate(d - w / 2), line.interpolate(d + w / 2), line.interpolate(d)
            straight = math.hypot(b.x - a.x, b.y - a.y) > w * 0.97
            far = all(math.hypot(mid.x - o[0], mid.y - o[1]) > 350 for o in seen[n])
            if straight and far:
                ang = math.atan2(b.y - a.y, b.x - a.x)
                if ang > math.pi / 2: ang -= math.pi
                if ang <= -math.pi / 2: ang += math.pi
                mx, my = (a.x + b.x) / 2, (a.y + b.y) / 2
                if place(mx, my, w, 14, ang):
                    seen[n].append((mx, my))
                    g = l.interpolate(d / line.length, normalized=True)
                    put('road', n, g.x, g.y, round(ang, 2))
            d += step
    label_out[z] = res

data = {'o': [W, S], 'b': [[S, W], [N, E]], 'areas': poly_out, 'lines': line_out, 'names': names, 'labels': label_out}
txt = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
open(out, 'w', encoding='utf-8').write(txt)
print('areas', len(poly_out), 'lines', len(line_out), 'names', len(names), 'labels', {z: len(v) for z, v in label_out.items()}, 'bytes', len(txt.encode()))
