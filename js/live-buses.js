/* Live shuttle buses on the Shuttles page. Positions come from /api/buses (see cloudflare-worker/buses). */
import { escapeHtml } from './api.js';
import { haversineKm } from './map.js';

const EVERY_MS = 30000;
const MAX_AGE_MS = 15 * 60 * 1000;
let timer = null; // one at a time, however often the page is opened

async function readBuses() {
  const res = await fetch(`${location.origin}/api/buses?_=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Bus service returned ${res.status}`);
  return res.json();
}

const minutesAgo = (iso) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
// Numbers sit outside translated text, so a new time does not ask the translation service again.
const num = (n) => `<span data-no-translate>${escapeHtml(n)}</span>`;

export function liveBuses(container, routes) {
  const stops = routes.flatMap((r) => r.stops);
  let buses = [];
  let layer = null;
  let map = null;

  const near = (bus) => {
    let best = null;
    let bestKm = Infinity;
    stops.forEach((s) => {
      const km = haversineKm(bus, s);
      if (km < bestKm) { bestKm = km; best = s; }
    });
    return best;
  };

  function show() {
    buses = buses.filter((b) => Date.now() - Date.parse(b.at) <= MAX_AGE_MS);
    const box = container.querySelector('#liveBusBox');
    if (box) {
      const groups = new Map();
      buses.forEach((b) => {
        const name = near(b)?.name || '';
        const g = groups.get(name) || { count: 0, moving: 0, at: b.at };
        g.count += 1;
        if (b.moving) g.moving += 1;
        if (b.at > g.at) g.at = b.at;
        groups.set(name, g);
      });
      box.hidden = !buses.length;
      const none = container.querySelector('#noLiveBus');
      if (none) none.hidden = buses.length > 0;
      box.innerHTML = buses.length ? `
        <p style="margin:0 0 8px;font-size:13.5px"><span class="badge badge-danger">● LIVE</span> ${num(buses.length)} <span>shuttle buses on the map now. Positions can be 1 to 2 minutes old.</span></p>
        <div style="display:grid;gap:6px">
          ${[...groups].sort((a, b) => b[1].count - a[1].count).map(([name, g]) => `
            <div class="notice notice-ok" style="margin:0;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div><strong>${escapeHtml(name)}</strong></div>
              <div>${num(g.count)} <span>${g.count === 1 ? 'bus nearby' : 'buses nearby'}</span>${g.moving ? ` · ${num(g.moving)} <span>moving</span>` : ''} · ${num(minutesAgo(g.at))} <span>min ago</span></div>
            </div>`).join('')}
        </div>
        <p style="margin:8px 0 0;font-size:12.5px;color:var(--ink-soft)">Buses are not marked by line. Read the parking lot name on the front of the bus before you board.</p>` : '';
    }
    if (map && window.L && container.contains(map.getContainer())) {
      layer?.remove();
      layer = window.L.layerGroup(buses.map((b) => window.L.marker([b.lat, b.lon], {
        title: 'Shuttle bus',
        icon: window.L.divIcon({ className: 'map-live-bus', html: '<b style="background:#dc2626">BUS</b>', iconSize: [48, 28], iconAnchor: [24, 14] }),
      }).bindPopup(`<strong>Shuttle bus</strong><br><small>${b.moving ? 'Moving' : 'Stopped'} near ${escapeHtml(near(b)?.name || '')} · ${minutesAgo(b.at)} min ago</small>`))).addTo(map);
    }
  }

  let ended = false;
  async function refresh() {
    try {
      const data = await readBuses();
      buses = data.buses || [];
      ended = Boolean(data.ended);
    } catch { /* keep the last positions until they are too old */ }
    if (container.isConnected) show();
  }

  clearInterval(timer);
  timer = setInterval(() => {
    // The view's own elements disappear when the visitor opens another page.
    if (ended || !container.querySelector('#liveBusBox')) return clearInterval(timer);
    if (!document.hidden && navigator.onLine) refresh();
  }, EVERY_MS);

  return {
    refresh,
    attach(newMap) { map = newMap; layer = null; show(); },
  };
}
