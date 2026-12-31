/* Puduvai Raksha — Smart Maps Engine
 * - Leaflet and a street map of Puducherry are stored in the app, so the map works offline.
 * - Online: live OpenStreetMap tiles and OSRM walking / driving routes are added on top.
 * - A simple SVG map is the last fallback.
 */
import { escapeHtml } from './api.js';

let leafletPromise = null;

export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'assets/vendor/leaflet/leaflet.css';
    document.head.appendChild(css);

    const script = document.createElement('script');
    script.src = 'assets/vendor/leaflet/leaflet.js';
    script.onload = () => resolve(window.L);
    script.onerror = () => {
      leafletPromise = null;
      reject(new Error('leaflet_load_failed'));
    };
    document.head.appendChild(script);
    setTimeout(() => {
      if (!window.L) {
        leafletPromise = null;
        reject(new Error('leaflet_timeout'));
      }
    }, 6000);
  });
  return leafletPromise;
}

const PIN_COLORS = {
  place: '#ef806e',
  beach: '#087e83',
  heritage: '#e87660',
  hidden: '#6b8e23',
  food: '#d98a1c',
  culture: '#7a5cc7',
  event: '#8e55b5',
  police: '#1d4ed8',
  hospital: '#c63836',
  pharmacy: '#d94862',
  toilet: '#0e7490',
  lactation: '#db2777',
  water: '#0284c7',
  fuel: '#ea580c',
  atm: '#4f46e5',
  fire: '#dc2626',
  rest: '#0d9488',
  other: '#64748b',
  transport: '#57534e',
  live_bus: '#dc2626',
  user: '#2563eb',
  helpdesk: '#0f766e',
  parking: '#a66208',
  newyear: '#7c3aed',
  report: '#b91c1c',
};

export function haversineKm(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export async function fetchRoutes(from, to, mode = 'walking') {
  const profile = mode === 'driving' ? 'driving' : 'foot';
  if (navigator.onLine) {
    try {
      const url = `https://router.project-osrm.org/route/v1/${profile}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson&alternatives=true`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.routes && data.routes.length) {
          return {
            source: 'osrm_live',
            routes: data.routes.map((r, i) => ({
              label: i === 0 ? 'Recommended Route' : `Alternate Route ${i}`,
              distanceKm: (r.distance / 1000).toFixed(2),
              durationMin: Math.max(1, Math.round(r.duration / 60)),
              coords: r.geometry.coordinates.map(([lon, lat]) => [lat, lon]),
            })),
          };
        }
      }
    } catch {
      // Fall through to honest offline estimate
    }
  }
  const straight = haversineKm(from, to);
  const factor = mode === 'driving' ? 1.32 : 1.22;
  const distKm = straight * factor;
  const speedKmh = mode === 'driving' ? 24 : 4.6;
  const midLat = (from.lat + to.lat) / 2;
  const midLon = (from.lon + to.lon) / 2;
  return {
    source: 'offline_estimate',
    routes: [
      {
        label: 'Estimated Direct Corridor (Offline)',
        distanceKm: distKm.toFixed(2),
        durationMin: Math.max(2, Math.round((distKm / speedKmh) * 60)),
        coords: [
          [from.lat, from.lon],
          [midLat + 0.002, midLon - 0.002],
          [to.lat, to.lon],
        ],
      },
      {
        label: 'Estimated Alternate Corridor (Offline)',
        distanceKm: (distKm * 1.15).toFixed(2),
        durationMin: Math.max(3, Math.round(((distKm * 1.15) / speedKmh) * 60)),
        coords: [
          [from.lat, from.lon],
          [midLat - 0.003, midLon + 0.002],
          [to.lat, to.lon],
        ],
      },
    ],
  };
}

function renderOfflineVectorMap(container, { markers = [], routes = [], onSelectMarker }) {
  const w = 780;
  const h = 420;
  // Puducherry coastal town bounding box
  const latMin = 11.875, latMax = 11.998;
  const lonMin = 79.745, lonMax = 79.865;
  const px = (lon) => 36 + ((lon - lonMin) / (lonMax - lonMin)) * (w - 130);
  const py = (lat) => h - 32 - ((lat - latMin) / (latMax - latMin)) * (h - 64);

  const seaX = px(79.837);
  const routeSvgs = routes.map((rt, idx) => {
    const pts = rt.coords.map(([lat, lon]) => `${px(lon).toFixed(1)},${py(lat).toFixed(1)}`).join(' ');
    const color = rt.color || (idx === 0 ? '#0B6B82' : '#C2185B');
    const dash = rt.color || idx === 0 ? '' : 'stroke-dasharray="9 6"';
    return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${rt.color || idx === 0 ? 4.5 : 3.5}" ${dash} stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>`;
  }).join('');

  const pinSvgs = markers.map((m, idx) => {
    if (typeof m.lat !== 'number' || typeof m.lon !== 'number') return '';
    const cx = Math.max(24, Math.min(w - 24, px(m.lon)));
    const cy = Math.max(24, Math.min(h - 24, py(m.lat)));
    const col = PIN_COLORS[m.kind] || '#087e83';
    return `<g class="svg-pin" data-idx="${idx}" style="cursor:pointer">
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="${col}" stroke="#fff" stroke-width="2.5"/>
      <title>${escapeHtml(m.title)} (${escapeHtml(m.sub || m.kind)})</title>
    </g>`;
  }).join('');

  container.innerHTML = `
    <svg class="map-fallback-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Puducherry offline coordinate map">
      <rect width="${w}" height="${h}" fill="#eaf3e6"/>
      <path d="M${seaX - 8} 0 Q${seaX + 18} 150 ${seaX - 18} 290 T${seaX - 28} ${h} L${w} ${h} L${w} 0Z" fill="#8ad0cd"/>
      <path d="M${seaX - 12} 0 Q${seaX + 14} 150 ${seaX - 22} 290 T${seaX - 32} ${h}" fill="none" stroke="#f4d4a8" stroke-width="10"/>
      <g stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity="0.85">
        <line x1="60" y1="${py(11.934)}" x2="${seaX - 14}" y2="${py(11.934)}"/>
        <line x1="60" y1="${py(11.953)}" x2="${seaX + 6}" y2="${py(11.953)}"/>
        <line x1="${px(79.826)}" y1="40" x2="${px(79.826)}" y2="${h - 40}"/>
        <line x1="${px(79.812)}" y1="60" x2="${px(79.812)}" y2="${h - 50}"/>
        <line x1="${px(79.835)}" y1="90" x2="${px(79.835)}" y2="${h - 110}"/>
      </g>
      <g font-family="Arial,sans-serif" font-weight="700" fill="#2c635f" font-size="11">
        <text x="18" y="24">PUDUCHERRY · OFFLINE COORDINATE MAP (NOT TO SCALE)</text>
        <text x="${seaX + 14}" y="120" fill="#18595f">Bay of</text>
        <text x="${seaX + 14}" y="135" fill="#18595f">Bengal</text>
        <text x="${px(79.833) - 38}" y="${py(11.934) - 16}" font-size="10">White Town</text>
        <text x="${px(79.811) - 30}" y="${py(11.931) + 22}" font-size="10">Bus Stand</text>
        <text x="${px(79.798) - 24}" y="${py(11.953) - 14}" font-size="10">JIPMER</text>
        <text x="${px(79.749)}" y="${py(11.946) + 20}" font-size="10">Ousteri Lake</text>
      </g>
      ${routeSvgs}
      ${pinSvgs}
    </svg>
    <div style="position:absolute;bottom:8px;left:10px;background:rgba(255,253,248,0.92);padding:4px 10px;border-radius:8px;font-size:11px;font-weight:700;color:#4e6e6a">
      Offline vector map active · Tap any pin for details
    </div>`;

  container.querySelectorAll('.svg-pin').forEach((el) => {
    el.addEventListener('click', () => {
      const m = markers[Number(el.dataset.idx)];
      if (m && onSelectMarker) onSelectMarker(m);
    });
  });
}

export async function mountSmartMap(container, { center = [11.9338, 79.8335], zoom = 14, markers = [], routes = [], onSelectMarker = null } = {}) {
  try {
    const L = await loadLeaflet();
    container.innerHTML = '';
    const map = L.map(container, { scrollWheelZoom: false }).setView(center, zoom);
    map.attributionControl.setPrefix('');
    // Saved street map underneath, so the map works with no signal. Live tiles go on top.
    let savedBounds = [[11.906198, 79.799], [11.9588, 79.8412955]];
    let onlySaved = false;
    const savedOnly = () => {
      onlySaved = true;
      map.setMaxBounds(savedBounds);
      map.setMaxZoom(19);
      map.setMinZoom(Math.min(13, map.getBoundsZoom(savedBounds, true)));
    };
    const savedMap = import('./offline-map.js')
      .then((m) => m.offlineMapLayer(L))
      .then(({ layer, bounds }) => { savedBounds = bounds; return layer; })
      .catch(() => L.imageOverlay('assets/map-puducherry.jpg', savedBounds, { attribution: '&copy; OpenStreetMap contributors' }))
      .then((layer) => {
        // The page may have been redrawn while the saved map was loading.
        if (!container.contains(map.getPane('mapPane'))) return;
        layer.addTo(map);
        if (onlySaved) savedOnly();
      });
    if (!navigator.onLine) {
      onlySaved = true;
      await savedMap;
    } else {
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
      tiles.on('tileerror', () => { if (map.hasLayer(tiles)) { map.removeLayer(tiles); savedOnly(); } });
    }

    routes.forEach((rt, idx) => {
      const poly = L.polyline(rt.coords, {
        color: rt.color || (idx === 0 ? '#0B6B82' : '#C2185B'),
        weight: rt.color || idx === 0 ? 5 : 4,
        dashArray: rt.color || idx === 0 ? null : '8 7',
        opacity: 0.92,
      }).addTo(map);
      poly.bindTooltip(`${rt.label}`);
    });

    const group = L.featureGroup();
    markers.forEach((m) => {
      if (typeof m.lat !== 'number' || typeof m.lon !== 'number') return;
      const color = PIN_COLORS[m.kind] || '#087e83';
      const mk = (m.kind === 'live_bus'
        ? L.marker([m.lat, m.lon], {
            title: m.title,
            icon: L.divIcon({
              className: 'map-live-bus',
              html: `<b style="background:${escapeHtml(m.color || '#C2185B')}">${escapeHtml(m.busLabel || 'LIVE')}</b>`,
              iconSize: [48, 28],
              iconAnchor: [24, 14],
            }),
          })
        : m.kind === 'user'
        ? L.marker([m.lat, m.lon], {
            title: m.title,
            icon: L.divIcon({ className: 'map-user-dot', html: '<i></i>', iconSize: [18, 18], iconAnchor: [9, 9] }),
          })
        : m.badge
        ? L.marker([m.lat, m.lon], { title: m.title, icon: L.divIcon({ className: 'map-lot', html: `<b>${escapeHtml(m.badge)}</b>`, iconSize: [40, 28], iconAnchor: [20, 14] }) })
        : L.circleMarker([m.lat, m.lon], { radius: 8, fillColor: color, color: '#ffffff', weight: 2.5, fillOpacity: 0.95 })
      ).addTo(group);
      const html = `<strong>${escapeHtml(m.title)}</strong><br><small>${escapeHtml(m.sub || m.kind)}</small>${m.phone ? `<br><a href="tel:${escapeHtml(m.phone)}">Call ${escapeHtml(m.phone)}</a>` : ''}`;
      mk.bindPopup(html);
      if (onSelectMarker) mk.on('click', () => onSelectMarker(m));
    });
    group.addTo(map);
    if (routes.length && routes[0].coords.length) {
      map.fitBounds(L.latLngBounds(routes[0].coords).pad(0.2));
    }
    return { mode: 'leaflet_osm', map };
  } catch {
    renderOfflineVectorMap(container, { markers, routes, onSelectMarker });
    return { mode: 'offline_vector', map: null };
  }
}
