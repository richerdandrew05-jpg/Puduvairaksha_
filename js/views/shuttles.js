/* Shuttle Routes, Live GPS Tracking & Green Corridors View */
import { escapeHtml } from '../api.js';
import { mountSmartMap, haversineKm } from '../map.js';
import { formatIstTimestamp } from '../store.js';
import { liveBuses } from '../live-buses.js';

function isJsonFeedUrl(url = '') {
  const s = String(url || '').trim().toLowerCase();
  if (!s) return false;
  if (s.includes('google.com/maps') || s.includes('maps.app.goo.gl') || s.includes('goo.gl/maps')) return false;
  return /^https?:\/\//.test(s) || s.startsWith('./') || s.startsWith('/');
}

async function fetchLiveGpsPoint(url) {
  if (!navigator.onLine || !isJsonFeedUrl(url)) return null;
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return null;
    const data = await res.json();
    const row = Array.isArray(data) ? data[0] : data;
    const lat = Number(row?.lat ?? row?.latitude);
    const lon = Number(row?.lon ?? row?.lng ?? row?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return {
      lat,
      lon,
      updatedAt: row?.updated_at || row?.timestamp || new Date().toISOString(),
      label: row?.label || row?.vehicle || row?.bus_no || '',
    };
  } catch {
    return null;
  }
}

function findNearestStop(stops = [], point) {
  if (!point || !stops.length) return null;
  let best = null;
  let bestKm = Infinity;
  stops.forEach((s) => {
    const d = haversineKm(point, { lat: s.lat, lon: s.lon });
    if (d < bestKm) {
      bestKm = d;
      best = { ...s, distKm: d };
    }
  });
  return best;
}

export async function renderShuttles(container, ctx) {
  const routes = ctx.data.shuttle_routes || [];
  const corridors = ctx.data.green_corridors || [];
  let selectedId = 'all';
  let userPos = null;
  let liveFeedPoints = {};
  let pollTimer = null;
  let busBoard = null;
  let lastMap = null;

  async function refreshLiveFeeds() {
    const updates = await Promise.all(
      routes.map(async (r) => {
        if (!isJsonFeedUrl(r.live_gps_url)) return [r.id, null];
        const pt = await fetchLiveGpsPoint(r.live_gps_url);
        return [r.id, pt];
      })
    );
    let changed = false;
    updates.forEach(([id, pt]) => {
      if (pt) {
        liveFeedPoints[id] = pt;
        changed = true;
      }
    });
    return changed;
  }

  function getRouteLivePos(r) {
    if (liveFeedPoints[r.id]) return { ...liveFeedPoints[r.id], source: 'live_feed' };
    if (typeof r.live_lat === 'number' && typeof r.live_lon === 'number') {
      return {
        lat: r.live_lat,
        lon: r.live_lon,
        updatedAt: r.live_updated_at || null,
        label: r.live_bus_label || '',
        source: 'admin_gps',
      };
    }
    return null;
  }

  async function draw() {
    if (!container.isConnected) {
      clearInterval(pollTimer);
      return;
    }
    const shown = selectedId === 'all' ? routes : routes.filter((r) => r.id === selectedId);
    const mapRoutes = shown.map((r) => ({
      label: r.name,
      distanceKm: r.stops.length,
      durationMin: 15,
      coords: r.stops.map((s) => [s.lat, s.lon]),
      color: r.color,
    }));
    const mapMarkers = [];
    const liveStatuses = [];
    let nearestToUser = null;

    shown.forEach((r) => {
      r.stops.forEach((s) => mapMarkers.push({ lat: s.lat, lon: s.lon, title: s.name, sub: r.name, kind: 'transport' }));
      const live = getRouteLivePos(r);
      if (live) {
        const nearestStop = findNearestStop(r.stops, live);
        liveStatuses.push({ route: r, live, nearestStop });
        mapMarkers.push({
          lat: live.lat,
          lon: live.lon,
          title: `${live.label || r.name.split('—')[0].trim()} (LIVE)`,
          sub: `${nearestStop ? `Near ${nearestStop.name} (${nearestStop.distKm.toFixed(2)} km)` : r.name}${live.updatedAt ? ` · ${formatIstTimestamp(live.updatedAt)}` : ''}`,
          kind: 'live_bus',
          color: r.color,
          busLabel: 'LIVE',
        });
      }
      if (userPos) {
        const st = findNearestStop(r.stops, userPos);
        if (st && (!nearestToUser || st.distKm < nearestToUser.distKm)) {
          nearestToUser = { ...st, routeName: r.name };
        }
      }
    });

    if (userPos) {
      mapMarkers.push({
        lat: userPos.lat,
        lon: userPos.lon,
        title: 'You are here',
        sub: nearestToUser ? `Nearest stop: ${nearestToUser.name} (${nearestToUser.distKm.toFixed(2)} km)` : 'Current GPS location',
        kind: 'user',
      });
    }

    mapMarkers.push({ lat: 11.9328, lon: 79.8321, title: 'Ambour Salai Drop Point', sub: 'Short walk to White Town & Beach Road', kind: 'helpdesk' });
    mapMarkers.push({ lat: 11.9318, lon: 79.8325, title: 'IGGGH&PGI Hospital', sub: 'Green Corridor Destination', kind: 'hospital', phone: '0413-2336050' });

    const anyExternalLink = shown.some((r) => r.live_gps_url && !isJsonFeedUrl(r.live_gps_url));

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <div class="eyebrow">PARK OUTSIDE · RIDE IN · 25 ELECTRIC + 5 MINI-BUSES (30 FREE SHUTTLES)</div>
            <h1>Shuttle Bus Routes</h1>
            <p>From 31 December 2026 afternoon (White Town closed 2:00 PM – 9:00 AM on 1 Jan), free PRTC shuttle buses link the 10 designated parking lots with <strong>Ambour Salai</strong> (a short walk from Beach Road &amp; White Town).</p>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-gold" id="locateShuttleBtn">Locate Me &amp; Nearest Stop</button>
            <a class="btn btn-navy" href="tel:9489205029">☎ Help: 94892 05029</a>
          </div>
        </div>

        ${userPos && nearestToUser ? `
          <div class="notice notice-ok" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
            <div><strong>Nearest Shuttle Stop:</strong> ${escapeHtml(nearestToUser.name)} — <strong>${nearestToUser.distKm.toFixed(2)} km away</strong> (${escapeHtml(nearestToUser.routeName.split('—')[0].trim())})</div>
            <a class="btn btn-primary btn-sm" href="https://www.google.com/maps/dir/?api=1&destination=${nearestToUser.lat},${nearestToUser.lon}&travelmode=walking" target="_blank" rel="noopener">Walk to Stop</a>
          </div>
        ` : ''}

        <section class="card" style="margin-bottom:16px;border-left:6px solid var(--teal)">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
            <h3 style="margin:0">Live Shuttle GPS Tracker</h3>
            <button type="button" class="btn btn-outline btn-sm" id="refreshShuttleGpsBtn">Refresh Live GPS</button>
          </div>
          <div id="liveBusBox" hidden></div>
          ${liveStatuses.length || anyExternalLink ? `
            <div style="display:grid;gap:8px">
              ${liveStatuses.map(({ route, live, nearestStop }) => `
                <div class="notice notice-ok" style="margin:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                  <div>
                    <span class="badge badge-danger" style="margin-right:6px">● LIVE</span>
                    <strong>${escapeHtml(live.label || route.name.split('—')[0].trim())}</strong>
                    ${nearestStop ? ` · Near <strong>${escapeHtml(nearestStop.name)}</strong> (${nearestStop.distKm.toFixed(2)} km)` : ''}
                    ${live.updatedAt ? `<br><small>Updated: ${escapeHtml(formatIstTimestamp(live.updatedAt))}</small>` : ''}
                  </div>
                  <div class="btn-row">
                    <a class="btn btn-primary btn-sm" href="https://www.google.com/maps?q=${encodeURIComponent(`${live.lat},${live.lon}`)}" target="_blank" rel="noopener">Open in Maps</a>
                    ${route.live_gps_url && !isJsonFeedUrl(route.live_gps_url) ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(route.live_gps_url)}" target="_blank" rel="noopener">Live Link</a>` : ''}
                  </div>
                </div>
              `).join('')}
              ${shown.filter((r) => !getRouteLivePos(r) && r.live_gps_url && !isJsonFeedUrl(r.live_gps_url)).map((r) => `
                <div class="notice notice-info" style="margin:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                  <div><strong>${escapeHtml(r.name)}</strong> — Live tracking link connected</div>
                  <a class="btn btn-primary btn-sm" href="${escapeHtml(r.live_gps_url)}" target="_blank" rel="noopener">Track Live Location</a>
                </div>
              `).join('')}
            </div>
          ` : `
            <p id="noLiveBus" style="margin:0;font-size:13.5px;color:var(--ink-soft)">No shuttle bus is currently sharing a live GPS position. Tap <strong>Locate Me &amp; Nearest Stop</strong> above to find your closest stop.</p>
          `}
        </section>

        <div class="notice notice-warn">
          <strong>Confirmation Status:</strong> PRTC &amp; Tourism Department confirmation for the 30 mini-buses, frequency, last bus timing, and Old Jail (J.N. St) stop are <strong>pending official police order</strong>. Always ask the volunteer for the last bus time back!
        </div>

        <!-- Schematic Route Diagram inspired by Raksha Advisory Page 10 -->
        <div class="card" style="margin-bottom:16px">
          <h3 style="margin-bottom:10px">Simple Route Guide (Swipe sideways on small screens)</h3>
          <div class="schematic-scroll">
          <svg viewBox="0 0 820 300" role="img" aria-label="Shuttle route schematic converging on Ambour Salai and White Town">
            <rect x="730" y="0" width="90" height="300" fill="#7BC8D6"/>
            <text x="775" y="152" font-size="18" font-weight="800" fill="#0D2C4D" text-anchor="middle" transform="rotate(90 775 152)">SEA (Bay of Bengal)</text>

            <rect x="520" y="65" width="190" height="170" rx="14" fill="#F4B829"/>
            <text x="615" y="130" font-size="22" font-weight="800" fill="#0D2C4D" text-anchor="middle">White Town</text>
            <text x="615" y="156" font-size="13" font-weight="700" fill="#0D2C4D" text-anchor="middle">ON FOOT ONLY (2 PM–9 AM)</text>
            <text x="615" y="182" font-size="12" font-weight="700" fill="#0D2C4D" text-anchor="middle">Beach Road →</text>

            <rect x="444" y="42" width="38" height="226" rx="19" fill="#0D2C4D"/>
            <text x="463" y="155" font-size="13" font-weight="800" fill="#fff" text-anchor="middle" transform="rotate(-90 463 155)">AMBOUR SALAI</text>
            <text x="500" y="156" font-size="26" font-weight="900" fill="#C2185B" text-anchor="middle">→</text>

            <polyline points="80,55 462,55" fill="none" stroke="#C2185B" stroke-width="10" stroke-linecap="round"/>
            <circle cx="80" cy="55" r="10" fill="#fff" stroke="#C2185B" stroke-width="5"/>
            <circle cx="205" cy="55" r="10" fill="#fff" stroke="#C2185B" stroke-width="5"/>
            <circle cx="335" cy="55" r="10" fill="#fff" stroke="#C2185B" stroke-width="5"/>
            <text x="80" y="34" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">Fathima School</text>
            <text x="205" y="34" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">Vasavi School</text>
            <text x="335" y="34" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">Bharathidasan Coll.</text>
            <text x="530" y="42" font-size="14" font-weight="800" fill="#C2185B">North Line</text>
            <text x="530" y="57" font-size="11" font-weight="600" fill="#0D2C4D">via M.G. Rd &amp; S.V. Patel Salai</text>

            <polyline points="80,152 444,152" fill="none" stroke="#D97706" stroke-width="10" stroke-linecap="round"/>
            <circle cx="80" cy="152" r="10" fill="#fff" stroke="#D97706" stroke-width="5"/>
            <circle cx="220" cy="152" r="10" fill="#fff" stroke="#D97706" stroke-width="5"/>
            <circle cx="345" cy="152" r="10" fill="#fff" stroke="#D97706" stroke-width="5"/>
            <text x="80" y="131" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">New Bus Stand</text>
            <text x="220" y="131" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">Anna Tidal</text>
            <text x="345" y="131" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">Old Bus Stand</text>
            <text x="80" y="180" font-size="13" font-weight="800" fill="#B45309">West Line</text>
            <text x="150" y="180" font-size="11" font-weight="600" fill="#3D5568">by M.M. Salai &amp; Bussy St</text>

            <polyline points="75,252 462,252" fill="none" stroke="#0B6B82" stroke-width="10" stroke-linecap="round"/>
            <circle cx="75" cy="252" r="10" fill="#fff" stroke="#0B6B82" stroke-width="5"/>
            <circle cx="170" cy="252" r="10" fill="#fff" stroke="#0B6B82" stroke-width="5"/>
            <circle cx="272" cy="252" r="10" fill="#fff" stroke="#0B6B82" stroke-width="5"/>
            <circle cx="375" cy="252" r="10" fill="#fff" stroke="#0B6B82" stroke-width="5"/>
            <text x="75" y="232" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">Pondy Marina</text>
            <text x="170" y="232" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">New Port</text>
            <text x="272" y="232" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">IG Stadium</text>
            <text x="375" y="232" font-size="12" font-weight="800" fill="#0D2C4D" text-anchor="middle">Petit Seminaire</text>
            <text x="530" y="254" font-size="14" font-weight="800" fill="#0B6B82">South Line</text>
            <text x="530" y="270" font-size="11" font-weight="600" fill="#0D2C4D">by Sonampalayam Jn</text>
          </svg>
          </div>
          <p style="font-size:12px;color:var(--muted);margin:8px 0 0">Buses display the parking lot name &amp; pick-up point on BOTH front and back. Photograph your parking lot name &amp; entrance before boarding!</p>
        </div>

        <div class="chip-row">
          <button class="chip ${selectedId === 'all' ? 'active' : ''}" data-sline="all">All 3 Lines</button>
          ${routes.map((r) => `<button class="chip ${selectedId === r.id ? 'active' : ''}" data-sline="${escapeHtml(r.id)}">${escapeHtml(r.name.split('—')[0].trim())}</button>`).join('')}
        </div>

        <div class="card" style="margin-bottom:16px">
          <div id="shuttleMapBox" class="map-box small" aria-label="Shuttle route map"></div>
        </div>

        <div style="display:grid;gap:14px;margin-bottom:20px">
          ${shown.map((r) => {
            const live = getRouteLivePos(r);
            return `
            <article class="shuttle-line-card" style="border-top-color:${escapeHtml(r.color)}">
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
                <h3 style="margin:0;color:${escapeHtml(r.color)}">${escapeHtml(r.name)}</h3>
                <div class="btn-row">
                  ${live ? '<span class="badge badge-danger">● LIVE GPS</span>' : ''}
                  <span class="badge badge-warn">Draft — Confirm PRTC Timing</span>
                </div>
              </div>
              <p style="margin:4px 0 8px;font-size:13px;color:var(--muted)"><strong>Corridor:</strong> ${escapeHtml(r.corridor)} · ${escapeHtml(r.buses_note)}</p>
              <div class="stop-chain">
                ${r.stops.map((s, idx) => `<span class="stop-node">${idx + 1}. ${escapeHtml(s.name)}</span>${idx < r.stops.length - 1 ? '<span class="stop-arrow">→</span>' : ''}`).join('')}
              </div>
              ${r.live_gps_url ? `<div class="btn-row" style="margin:8px 0"><a class="btn btn-primary btn-sm" href="${escapeHtml(r.live_gps_url)}" target="_blank" rel="noopener">Open Live Shuttle GPS Link</a></div>` : ''}
              <div class="notice" style="margin:8px 0 0;font-size:12.5px">
                <strong>Full loop:</strong> ${escapeHtml(r.full_path)}
              </div>
            </article>`;
          }).join('')}
        </div>

        <section class="card" style="border-left:6px solid var(--ok)">
          <h3>Ambulance Green Corridors → IGGGH&amp;PGI Hospital</h3>
          <p>Emergency routes earmarked for ambulances. <strong>Keep Victor Simonel Street clear</strong> — all three corridors use it!</p>
          <div class="card-grid">
            ${corridors.map((gc) => `
              <div class="notice notice-ok" style="margin:0">
                <strong>From ${escapeHtml(gc.from)}</strong><br>
                <small>${escapeHtml(gc.route)}</small>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;

    container.querySelectorAll('[data-sline]').forEach((b) =>
      b.addEventListener('click', () => { selectedId = b.dataset.sline; draw(); })
    );
    container.querySelector('#locateShuttleBtn')?.addEventListener('click', () => {
      if (!navigator.geolocation) return ctx.toast('GPS not supported on this device.', 'warn');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          userPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          ctx.toast('Found your location and nearest shuttle stop!', 'ok');
          draw();
        },
        () => ctx.toast('Location permission denied — enable GPS to find nearest stop.', 'warn'),
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });
    container.querySelector('#refreshShuttleGpsBtn')?.addEventListener('click', async () => {
      await Promise.all([refreshLiveFeeds(), busBoard?.refresh()]);
      ctx.toast('Checked live shuttle GPS status.', 'info');
      draw();
    });

    const mounted = await mountSmartMap(container.querySelector('#shuttleMapBox'), {
      center: userPos ? [userPos.lat, userPos.lon] : [11.9328, 79.8290],
      zoom: 13,
      markers: mapMarkers,
      routes: mapRoutes,
    });
    lastMap = mounted.map;
    busBoard?.attach(lastMap);
  }

  await refreshLiveFeeds();
  await draw();
  // After the page is on screen, so a slow bus service never delays it.
  busBoard = liveBuses(container, routes);
  busBoard.attach(lastMap);
  busBoard.refresh();
  if (routes.some((r) => isJsonFeedUrl(r.live_gps_url))) {
    pollTimer = setInterval(async () => {
      if (!container.isConnected) return clearInterval(pollTimer);
      const changed = await refreshLiveFeeds();
      if (changed) draw();
    }, 15000);
  }
}
