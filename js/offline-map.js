/* Puduvai Raksha: the saved street map.
 * Draws roads, water, parks and names from assets/map-offline.json, so it stays sharp at every zoom with no signal.
 * The file is made by tools/offline-map from open OpenStreetMap data (Overture Maps release).
 */
let dataPromise = null;

const AREA_FILL = {
  farm: '#eef0d5', green: '#c9e2b8', park: '#bfe3b4', campus: '#f6f0d3', hospital: '#fbe3e0',
  works: '#e9e2ec', wet: '#cfe6dc', sand: '#f6e3b4', pitch: '#a9dcc0', water: '#a5d3e0',
};
/* rank: [colour, edge colour, width at zoom 13, 15, 17, 19, first zoom shown] */
const LINES = {
  1: ['#f4a58a', '#c9745a', [3, 6, 13, 26], 0],
  2: ['#f8c98a', '#cf9a4e', [2.6, 5.5, 12, 24], 0],
  3: ['#fbe69a', '#cdb25a', [2.2, 5, 11, 22], 0],
  4: ['#ffffff', '#bfb8a8', [1.6, 4.2, 10, 20], 0],
  5: ['#ffffff', '#cfc9bc', [0.7, 2.4, 8, 17], 13],
  6: ['#ffffff', '#d8d3c8', [0.5, 1.6, 5, 11], 15],
  7: ['#b79b7c', null, [0.6, 1, 1.6, 2.5], 16],
  8: ['#6f7480', null, [1.2, 1.8, 2.6, 3.5], 0],
  9: ['#a5d3e0', null, [0.8, 1.6, 4, 8], 14],
};

const mercY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
const mercX = (lon) => (lon + 180) / 360;

function lineWidth(stops, z) {
  const at = Math.max(0, Math.min(3, (z - 13) / 2));
  const i = Math.min(2, Math.floor(at));
  return stops[i] * Math.pow(stops[i + 1] / stops[i], at - i);
}

/* Steps of 0.00001 degree back to map positions (0 to 1 across the world), with the shape's limits. */
function unpack(steps, origin) {
  const out = new Float64Array(steps.length);
  let x = 0, y = 0, x0 = 2, y0 = 2, x1 = -1, y1 = -1;
  for (let i = 0; i < steps.length; i += 2) {
    x += steps[i]; y += steps[i + 1];
    const mx = mercX(origin[0] + x / 1e5), my = mercY(origin[1] + y / 1e5);
    out[i] = mx; out[i + 1] = my;
    if (mx < x0) x0 = mx; if (mx > x1) x1 = mx;
    if (my < y0) y0 = my; if (my > y1) y1 = my;
  }
  return { p: out, x0, y0, x1, y1 };
}

function loadData() {
  if (!dataPromise) {
    dataPromise = fetch('assets/map-offline.json').then(async (res) => {
      if (!res.ok) throw new Error('offline_map_missing');
      const d = await res.json();
      const areas = d.areas.map(([kind, rings]) => {
        const r = rings.map((s) => unpack(s, d.o));
        return { kind, rings: r, x0: r[0].x0, y0: r[0].y0, x1: r[0].x1, y1: r[0].y1 };
      });
      const lines = d.lines.map(([rank, steps]) => Object.assign(unpack(steps, d.o), { rank }));
      const labels = {};
      Object.keys(d.labels).forEach((z) => {
        labels[z] = d.labels[z].map(([kind, name, x, y, angle]) => ({
          kind, text: d.names[name], angle: angle || 0, x: mercX(d.o[0] + x / 1e5), y: mercY(d.o[1] + y / 1e5),
        }));
      });
      return { bounds: d.b, areas, lines, labels };
    }).catch((err) => { dataPromise = null; throw err; });
  }
  return dataPromise;
}

function trace(g, p, k, ox, oy) {
  g.moveTo(p[0] * k - ox, p[1] * k - oy);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * k - ox, p[i + 1] * k - oy);
}

/* Long names go on two lines, split at the space nearest the middle. */
function twoLines(text) {
  if (text.length <= 16 || !text.includes(' ')) return [text];
  const mid = text.length / 2;
  let cut = -1;
  for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) {
    if (cut < 0 || Math.abs(i - mid) < Math.abs(cut - mid)) cut = i;
  }
  return [text.slice(0, cut), text.slice(cut + 1)];
}

function drawTile(g, data, coords, size, font) {
  const z = coords.z;
  const k = 256 * Math.pow(2, z);
  const ox = coords.x * size, oy = coords.y * size;
  const near = (s, pad) => s.x1 * k > ox - pad && s.x0 * k < ox + size + pad && s.y1 * k > oy - pad && s.y0 * k < oy + size + pad;

  g.fillStyle = '#f4f0e6';
  g.fillRect(0, 0, size, size);

  data.areas.forEach((a) => {
    if (!near(a, 1)) return;
    g.beginPath();
    a.rings.forEach((r) => { trace(g, r.p, k, ox, oy); g.closePath(); });
    g.fillStyle = AREA_FILL[a.kind];
    g.fill('evenodd');
  });

  g.lineCap = 'round';
  g.lineJoin = 'round';
  const seen = data.lines.filter((l) => z >= LINES[l.rank][3] && near(l, 16));
  const pass = (rank, colour, width, dash) => {
    g.beginPath();
    seen.forEach((l) => { if (l.rank === rank) trace(g, l.p, k, ox, oy); });
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.setLineDash(dash || []);
    g.stroke();
  };
  pass(9, LINES[9][0], lineWidth(LINES[9][2], z));
  for (let r = 6; r >= 1; r--) {
    const w = lineWidth(LINES[r][2], z);
    if (z >= 14 || r < 5) pass(r, LINES[r][1], w + 1.6);
  }
  pass(7, LINES[7][0], lineWidth(LINES[7][2], z), [4, 3]);
  for (let r = 6; r >= 1; r--) pass(r, z < 14 && r === 5 ? '#ddd6c8' : LINES[r][0], lineWidth(LINES[r][2], z));
  pass(8, LINES[8][0], lineWidth(LINES[8][2], z));
  pass(8, '#ffffff', lineWidth(LINES[8][2], z) * 0.5, [6, 6]);
  g.setLineDash([]);

  const labelZoom = Math.min(18, Math.max(12, z));
  const STYLE = [['700 13px ', '#3b4a5a'], ['600 11px ', '#5a4a78'], ['italic 600 12px ', '#2f6f85'], ['500 11px ', '#4a4438']];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeStyle = 'rgba(255,255,255,.92)';
  g.lineWidth = 3;
  data.labels[labelZoom].forEach((l) => {
    const x = l.x * k - ox, y = l.y * k - oy;
    if (x < -160 || y < -160 || x > size + 160 || y > size + 160) return;
    g.save();
    g.translate(x, y);
    if (l.angle) g.rotate(l.angle);
    g.font = STYLE[l.kind][0] + font;
    g.fillStyle = STYLE[l.kind][1];
    const rows = l.kind === 3 ? [l.text] : twoLines(l.text);
    rows.forEach((row, i) => {
      const dy = (i - (rows.length - 1) / 2) * 14;
      g.strokeText(row, 0, dy);
      g.fillText(row, 0, dy);
    });
    g.restore();
  });
}

/* Returns { layer, bounds }, or throws if the saved map data cannot be read. */
export async function offlineMapLayer(L) {
  const data = await loadData();
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font').trim() || 'sans-serif';
  if (document.fonts && document.fonts.load) {
    await Promise.race([
      Promise.all(['500 11px ', '700 13px '].map((f) => document.fonts.load(f + font))).catch(() => {}),
      new Promise((done) => setTimeout(done, 1000)),
    ]);
  }
  const Layer = L.GridLayer.extend({
    createTile(coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize().x;
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      tile.width = tile.height = Math.round(size * ratio);
      const g = tile.getContext('2d');
      g.scale(ratio, ratio);
      drawTile(g, data, coords, size, font);
      return tile;
    },
  });
  const layer = new Layer({
    bounds: data.bounds, minZoom: 11, maxZoom: 19, zIndex: 0,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, Overture Maps',
  });
  return { layer, bounds: data.bounds };
}
