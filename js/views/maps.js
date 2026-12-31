/* Parking: 10 lots with photo, map, directions and QR, plus two-wheeler streets, map and routes */
import { escapeHtml } from '../api.js';
import { t } from '../i18n.js';
import { icon } from '../icons.js';
import { getParked, setParked, directionsUrl, qrUrl } from '../parked.js';
import { getAggregateParkingStats, getParkingSlotStats, isItemPublicVisible, renderSlotMeterHtml, sortParkingBySpace, statusBadgeMeta } from '../store.js';
import { sortByVehicle } from '../vehicle-slots.js';
import { mountSmartMap, fetchRoutes, haversineKm } from '../map.js';
import { renderQRSvg, downloadQRPng } from '../qrcode.js';

const PRESET_POINTS = [
  { name: 'Promenade Beach (Gandhi Statue)', lat: 11.9325, lon: 79.8358 },
  { name: 'Puducherry New Bus Stand', lat: 11.9324, lon: 79.8162 },
  { name: 'New Port, Uppalam (Parking)', lat: 11.9176, lon: 79.8250 },
  { name: 'Indira Gandhi Stadium (Parking)', lat: 11.9221, lon: 79.8284 },
  { name: 'Pondy Marina (Parking)', lat: 11.9130, lon: 79.8294 },
  { name: 'Fathima School, Karuvadikuppam (Parking)', lat: 11.9557, lon: 79.8258 },
  { name: 'Puducherry Railway Station', lat: 11.9251, lon: 79.8279 },
  { name: 'IGGGH&PGI Hospital', lat: 11.9318, lon: 79.8325 },
];

function shuttleBadge(note = '') {
  const s = note.toLowerCase();
  if (s.includes('walk in')) return '<span class="badge badge-navy">Walk in</span>';
  if (s.includes('south')) return '<span class="badge" style="background:#0B6B82;color:#fff">South Shuttle</span>';
  if (s.includes('north')) return '<span class="badge" style="background:#C2185B;color:#fff">North Shuttle</span>';
  if (s.includes('west')) return '<span class="badge" style="background:#D97706;color:#fff">West Shuttle</span>';
  return '<span class="badge badge-navy">Walk in</span>';
}

function vehicleChips(types = '') {
  const v = types.toLowerCase();
  const out = [];
  if (v.includes('heavy')) out.push('buses');
  if (v.includes('4w') || v.includes('both')) out.push('cars');
  if (v.includes('2w') || v.includes('both')) out.push('two-wheelers');
  const txt = out.length === 1 ? `${out[0]} only` : out.join(', ');
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

const STATUS = {
  open: ['badge-ok', 'Space available'], available: ['badge-ok', 'Space available'],
  filling_up: ['badge-warn', 'Filling up'], limited: ['badge-warn', 'Filling up'],
  full: ['badge-danger', 'Full'], closed: ['badge-navy', 'Closed'],
};
function parkingStatusBadge(pk) {
  const st = STATUS[pk.availability_status];
  if (!st) return '';
  // The time itself is in the space meter above.
  return `<span class="badge ${pk.is_stale ? 'badge-muted' : st[0]}">${st[1]}${pk.is_stale ? ' (old update)' : ''}</span>`;
}

function lotPicture(pk) {
  const map = `<img src="${escapeHtml(pk.map_url)}" alt="Map showing P${pk.lot_no}, ${escapeHtml(pk.name)}" width="960" height="600" loading="lazy">`;
  if (!pk.photo_url) return `<button type="button" class="lot-pic" data-zoom-lot="${pk.id}">${map}<span class="lot-no">P${pk.lot_no}</span></button>`;
  return `<button type="button" class="lot-pic" data-zoom-lot="${pk.id}">
    <img src="${escapeHtml(pk.photo_url)}" alt="${escapeHtml(pk.photo_caption)}" loading="lazy">
    <span class="lot-inset">${map}</span><span class="lot-no">P${pk.lot_no}</span>
    <span class="lot-cap">${pk.photo_kind === 'landmark' ? 'Look for: ' : ''}${escapeHtml(pk.photo_caption)}</span></button>`;
}

export async function renderMaps(container, ctx, params) {
  const places = (ctx.data.places || []).filter(isItemPublicVisible);
  const facilities = (ctx.data.facilities || []).filter(isItemPublicVisible);
  let parking = (ctx.data.parking || []).filter(isItemPublicVisible);
  let two_wheeler_streets = ctx.data.two_wheeler_streets || [];
  const activeLayers = new Set(['parking', 'emergency']);
  let routesData = null;
  let routeMode = 'walking';
  let fromIdx = 2;
  let toIdx = 0;
  let userPos = null;
  let vehicleFilter = 'all';
  const T = (k) => escapeHtml(t(k, ctx.lang));

  if (params && params.get('lat') && params.get('lon')) {
    const customLat = parseFloat(params.get('lat'));
    const customLon = parseFloat(params.get('lon'));
    const customLabel = params.get('label') || 'Selected Location';
    if (!Number.isNaN(customLat) && !Number.isNaN(customLon)) {
      if (!PRESET_POINTS.some((p) => p.name === customLabel)) {
        PRESET_POINTS.push({ name: customLabel, lat: customLat, lon: customLon });
      }
      toIdx = PRESET_POINTS.findIndex((p) => p.name === customLabel);
    }
  }

  function lotRange() {
    const numbers = parking.map((pk) => Number(pk.lot_no) || 0);
    return parking.length > 1 ? `P${Math.min(...numbers)} to P${Math.max(...numbers)}` : 'P1, P2…';
  }

  function buildMarkers() {
    const list = [];
    if (activeLayers.has('places')) {
      places.forEach((p) => list.push({ lat: p.lat, lon: p.lon, title: p.name, sub: `${p.category} · ${p.zone}`, kind: p.category }));
    }
    if (activeLayers.has('emergency')) {
      facilities.filter((f) => ['police', 'hospital', 'helpdesk'].includes(f.type)).forEach((f) =>
        list.push({ lat: f.lat, lon: f.lon, title: f.name, sub: `${f.type} · ${f.hours}`, phone: f.phone, kind: f.type })
      );
    }
    if (activeLayers.has('essentials')) {
      facilities.filter((f) => ['pharmacy', 'toilet', 'lactation', 'water', 'transport', 'fuel', 'atm', 'fire', 'rest', 'other'].includes(f.type)).forEach((f) =>
        list.push({ lat: f.lat, lon: f.lon, title: f.name, sub: `${f.type} · ${f.hours}`, phone: f.phone, kind: f.type })
      );
    }
    if (activeLayers.has('parking')) {
      parking.forEach((pk) =>
        list.push({ lat: pk.lat, lon: pk.lon, title: pk.name, sub: `${pk.capacity_note}`, kind: 'parking', badge: `P${pk.lot_no}` })
      );
    }
    return list;
  }

  /* The lot list on its own, so a live update leaves the map and route planner untouched. */
  function lotsHtml() {
    const parked = getParked();
    const aggSlots = getAggregateParkingStats(parking);
    const known = aggSlots.total > 0;
    let sortedParking = parking.map((pk) => ({
      ...pk,
      distKm: userPos ? haversineKm(userPos, { lat: pk.lat, lon: pk.lon }) : null,
    }));
    if (vehicleFilter === 'heavy') sortedParking = sortedParking.filter((p) => p.vehicle_types.includes('heavy'));
    if (vehicleFilter === '4W') sortedParking = sortedParking.filter((p) => p.vehicle_types.includes('4W') || p.vehicle_types === 'both');
    if (vehicleFilter === '2W') sortedParking = sortedParking.filter((p) => p.vehicle_types.includes('2W') || p.vehicle_types === 'both');
    if (userPos) sortedParking.sort((a, b) => a.distKm - b.distKm);
    else {
      sortedParking = sortParkingBySpace(sortedParking);
      const type = { '4W': 'cars', '2W': '2w', heavy: 'heavy' }[vehicleFilter];
      if (type) sortedParking = sortByVehicle(sortedParking, type, (pk) => { const s = getParkingSlotStats(pk); return s.level === 'closed' ? -2 : s.hasCapacity ? s.pctAvailable : -1; });
    }

    return `
          <div class="slot-overall-meter slot-overall-light" role="group" aria-label="Total parking availability">
            <div class="slot-overall-labels">
              <span><strong>All Lots Summary:</strong> ${known ? `${aggSlots.pctAvailable}% available · ${aggSlots.pctOccupied}% occupied` : 'Availability not confirmed right now'} (Heavy · Cars · 2W)</span>
              <span class="slot-meter-pct" style="background:${aggSlots.color}">${known ? `${aggSlots.pctAvailable}% Free` : '—'}</span>
            </div>
            <div class="slot-meter-track slot-track-lg" role="progressbar" aria-valuenow="${aggSlots.pctAvailable}" aria-valuemin="0" aria-valuemax="100">
              <div class="slot-meter-fill" style="width:${aggSlots.pctAvailable}%;background:${aggSlots.color}"></div>
            </div>
          </div>
          <div class="chip-row" role="group" aria-label="Vehicle type">
            ${[['all', 'All vehicles'], ['2W', 'Two-wheeler'], ['4W', 'Car'], ['heavy', 'Bus']].map(([k, l]) => `<button class="chip ${vehicleFilter === k ? 'active' : ''}" aria-pressed="${vehicleFilter === k}" data-vf="${k}">${l}</button>`).join('')}
          </div>
          <div class="card-grid">
            ${sortedParking.map((pk) => `
              <article class="lot" id="lot-${pk.lot_no}">
                ${lotPicture(pk)}
                <div class="lot-body">
                  <h3>${escapeHtml(pk.name)}</h3>
                  <p>${escapeHtml(pk.how_to_find || pk.zone)}${pk.distKm !== null ? `. <strong>${pk.distKm.toFixed(1)} km from you</strong>` : ''}</p>
                  ${renderSlotMeterHtml(pk, { compact: true })}
                  <dl><div><dt>For</dt><dd>${vehicleChips(pk.vehicle_types)}</dd></div><div><dt>Then</dt><dd>${shuttleBadge(pk.capacity_note)}</dd></div></dl>
                  <div>${parkingStatusBadge(pk)}
                  ${(() => { const vst = statusBadgeMeta(pk.status || pk.data_source); return `<span class="badge ${vst.cls}" style="margin-left:4px">${escapeHtml(vst.label)}</span>`; })()}</div>
                  <div class="btn-row">
                    <a class="btn btn-primary btn-sm" href="${directionsUrl(pk, 'driving')}" target="_blank" rel="noopener">${icon('pin', 18)} Drive</a>
                    <a class="btn btn-outline btn-sm" href="${directionsUrl(pk, 'walking')}" target="_blank" rel="noopener">Walk</a>
                    <button class="btn btn-secondary btn-sm" data-lot-qr="${pk.id}">${icon('qr', 18)} ${T('show_qr')}</button>
                    <button class="btn btn-outline btn-sm ${parked && parked.name === pk.name ? 'is-parked' : ''}" data-park-here="${pk.id}">${icon('car', 18)} ${T('park_here')}</button>
                  </div>
                </div>
              </article>`).join('')}
          </div>
          <div class="notice">
            Parking availability is shown as percentages across designated lots (Heavy · Cars · Two-Wheelers). Please confirm final availability with on-site officials. Need help now? Call <a href="tel:9489205029"><strong>94892 05029</strong></a> or <a href="tel:1073"><strong>1073</strong></a>.
          </div>
          <p class="credits">Maps © OpenStreetMap contributors. Landmark photos: ${[...new Map(parking.filter((p) => p.photo_credit).map((p) => [p.photo_credit, p])).values()].map((p) => `<a href="${escapeHtml(p.photo_source)}" target="_blank" rel="noopener">${escapeHtml(p.photo_credit)}</a>`).join('; ')}.
</p>
    `;
  }

  function bindLots() {
    container.querySelectorAll('[data-vf]').forEach((b) =>
      b.addEventListener('click', () => { vehicleFilter = b.dataset.vf; render(); })
    );
    container.querySelectorAll('[data-lot-qr]').forEach((b) =>
      b.addEventListener('click', () => {
        const pk = parking.find((x) => String(x.id) === b.dataset.lotQr);
        if (!pk) return;
        const mapUrl = qrUrl(pk);
        const walkUrl = directionsUrl(pk, 'walking');
        const svg = renderQRSvg(mapUrl, { fg: '#0D2C4D' });
        ctx.openModal(`P${pk.lot_no}`, pk.name, `
          <div style="text-align:center">
            <div class="qr-svg-wrap">${svg}</div>
            <p style="font-size:13px">Scan with another phone to open verified driving entrance directions to this lot.<br>${vehicleChips(pk.vehicle_types)}</p>
            <div class="btn-row" style="justify-content:center">
              <button class="btn btn-primary btn-sm" id="dlLotQrPng" data-web-only>Download picture</button>
              <a class="btn btn-secondary btn-sm" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener">Drive Directions</a>
              <a class="btn btn-outline btn-sm" href="${escapeHtml(walkUrl)}" target="_blank" rel="noopener">Walk Directions</a>
            </div>
          </div>
        `);
        const dl = document.getElementById('dlLotQrPng');
        if (dl) dl.addEventListener('click', () => downloadQRPng(mapUrl, `${pk.name.replace(/[^a-z0-9]+/gi, '_')}_QR.png`, { token: pk.name, label: 'Scan for Parking Directions · Puduvai Raksha' }));
      })
    );

    container.querySelectorAll('[data-park-here]').forEach((b) =>
      b.addEventListener('click', () => {
        setParked(parking.find((x) => String(x.id) === b.dataset.parkHere));
        ctx.toast(t('park_saved', ctx.lang), 'ok');
        container.querySelectorAll('[data-park-here]').forEach((o) => o.classList.toggle('is-parked', o === b));
      })
    );
    container.querySelectorAll('[data-zoom-lot]').forEach((b) =>
      b.addEventListener('click', () => {
        const pk = parking.find((x) => String(x.id) === b.dataset.zoomLot);
        ctx.openModal(`P${pk.lot_no}`, pk.name, `<div class="lot-zoom">${pk.photo_url ? `<figure><img src="${escapeHtml(pk.photo_url)}" alt="${escapeHtml(pk.photo_caption)}"><figcaption>${escapeHtml(pk.photo_caption)}</figcaption></figure>` : ''}
          <figure><img src="${escapeHtml(pk.map_url)}" alt="Map"><figcaption>${escapeHtml(pk.how_to_find || '')}. ${T('gate_board')}.</figcaption></figure></div>
          ${pk.charges || pk.timings ? `<p>${pk.charges ? `<strong>Charges:</strong> ${escapeHtml(pk.charges)}<br>` : ''}${pk.timings ? `<strong>Hours:</strong> ${escapeHtml(pk.timings)}` : ''}</p>` : ''}
          <a class="btn btn-primary" href="${directionsUrl(pk)}" target="_blank" rel="noopener">${icon('pin', 18)} ${T('directions')}</a>`);
      })
    );
  }

  async function render() {
    const focusPt = PRESET_POINTS[toIdx] || PRESET_POINTS[0];

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <h1>${parking.length} parking lot${parking.length === 1 ? '' : 's'}</h1>
            <p>Park outside White Town, then ride the shuttle or walk in. The lot number (${lotRange()}) is the same on this page, the map and the QR.</p>
          </div>
          <div class="btn-row">
            <button class="btn btn-gold" id="findNearestBtn">${icon('pin', 20)} Nearest to me</button>
            <a class="btn btn-primary" href="#/shuttles">${icon('bus', 20)} Shuttle routes</a>
          </div>
        </div>

        <section class="lots">${lotsHtml()}</section>

        <!-- 15 Two-Wheeler Street Parking Lanes -->
        <section class="card" style="margin-bottom:20px;border-left:6px solid var(--teal)">
          <h3>Two-wheeler parking on ${two_wheeler_streets.length} streets</h3>
          <p>Between <strong>Mission Street</strong> and <strong>Ambour Salai</strong>. Park on the <strong>southern side only</strong>, then walk to Beach Road.</p>
          <div style="display:flex;flex-wrap:wrap;gap:7px">
            ${two_wheeler_streets.map((st, i) => `<span class="badge badge-teal">${i + 1}. ${escapeHtml(st)}</span>`).join('')}
          </div>
        </section>

        <!-- Interactive Map & Routes -->
        <div class="card" style="margin-bottom:16px">
          <div class="chip-row" style="margin-top:0">
            <button class="chip ${activeLayers.has('parking') ? 'active' : ''}" data-layer="parking">${parking.length} Parking Lots</button>
            <button class="chip ${activeLayers.has('emergency') ? 'active' : ''}" data-layer="emergency">Police / Hospitals / Help</button>
            <button class="chip ${activeLayers.has('essentials') ? 'active' : ''}" data-layer="essentials">Toilets / Lactation / Water / Pharmacy</button>
            <button class="chip ${activeLayers.has('places') ? 'active' : ''}" data-layer="places">Attractions</button>
          </div>
          <div id="smartMapBox" class="map-box" aria-label="Puducherry interactive map"></div>
          <div class="map-legend">
            <span><i class="dot" style="background:#C2185B"></i>Parking lot</span>
            <span><i class="dot" style="background:#1d4ed8"></i>Police</span>
            <span><i class="dot" style="background:#c63836"></i>Hospital</span>
            <span><i class="dot" style="background:#0B6B82"></i>Primary Route</span>
            <span><i class="dot" style="background:#e87660"></i>Alternate Route</span>
          </div>
          <div id="selectedPinInfo" class="notice" style="display:none;margin-top:10px"></div>
        </div>

        <div class="card-grid-2">
          <section class="card">
            <h3>Plan a route</h3>
            <p>Walking or driving between two places. Without signal you get a rough distance only.</p>
            <div class="form-grid">
              <div class="field">
                <label for="routeFrom">From</label>
                <select id="routeFrom">${PRESET_POINTS.map((p, i) => `<option value="${i}" ${i === fromIdx ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select>
              </div>
              <div class="field">
                <label for="routeTo">To</label>
                <select id="routeTo">${PRESET_POINTS.map((p, i) => `<option value="${i}" ${i === toIdx ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select>
              </div>
              <div class="btn-row">
                <button class="chip ${routeMode === 'walking' ? 'active' : ''}" data-mode="walking">Walking</button>
                <button class="chip ${routeMode === 'driving' ? 'active' : ''}" data-mode="driving">Driving</button>
                <button class="btn btn-primary btn-sm" id="calcRouteBtn">Find Routes</button>
              </div>
            </div>
            ${routesData ? `
              <div style="margin-top:12px;display:grid;gap:8px">
                <span class="badge ${routesData.source === 'osrm_live' ? 'badge-ok' : 'badge-warn'}">
                  ${routesData.source === 'osrm_live' ? 'Road route' : 'Rough distance, no signal'}
                </span>
                ${routesData.routes.map((r) => `<div class="notice" style="margin:0"><strong>${escapeHtml(r.label)}</strong> · ${r.distanceKm} km · ~${r.durationMin} min (${routeMode})</div>`).join('')}
              </div>
            ` : ''}
          </section>

          <section class="card">
            <h3>Before you leave your vehicle</h3>
            <p>Take a photo of the lot name and the gate. Tap <strong>${T('park_here')}</strong> on the lot above and Ami will show you the way back, even without signal.</p>
            <p>Keep valuables with you, and note the last shuttle time from the volunteer.</p>
          </section>
        </div>
      </div>
    `;

    const mapEl = container.querySelector('#smartMapBox');
    const pinInfo = container.querySelector('#selectedPinInfo');
    await mountSmartMap(mapEl, {
      center: [focusPt.lat, focusPt.lon],
      zoom: 14,
      markers: buildMarkers(),
      routes: routesData ? routesData.routes : [],
      onSelectMarker: (m) => {
        pinInfo.style.display = 'block';
        pinInfo.innerHTML = `<strong>${escapeHtml(m.title)}</strong> — ${escapeHtml(m.sub || m.kind)} ${m.phone ? ` · <a href="tel:${escapeHtml(m.phone)}">Call ${escapeHtml(m.phone)}</a>` : ''}`;
      },
    });

    container.querySelector('#findNearestBtn').addEventListener('click', () => {
      if (!navigator.geolocation) return ctx.toast('GPS not supported on this device.', 'warn');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          userPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          ctx.toast('Sorted parking lots by distance!', 'ok');
          render();
        },
        () => ctx.toast('Location permission denied — showing full list.', 'warn')
      );
    });

    bindLots();
    container.querySelectorAll('[data-layer]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const l = btn.dataset.layer;
        if (activeLayers.has(l)) activeLayers.delete(l); else activeLayers.add(l);
        render();
      })
    );
    container.querySelector('#routeFrom').addEventListener('change', (e) => { fromIdx = Number(e.target.value); });
    container.querySelector('#routeTo').addEventListener('change', (e) => { toIdx = Number(e.target.value); });
    container.querySelectorAll('[data-mode]').forEach((btn) =>
      btn.addEventListener('click', () => { routeMode = btn.dataset.mode; render(); })
    );
    container.querySelector('#calcRouteBtn').addEventListener('click', async () => {
      fromIdx = Number(container.querySelector('#routeFrom').value);
      toIdx = Number(container.querySelector('#routeTo').value);
      routesData = await fetchRoutes(PRESET_POINTS[fromIdx], PRESET_POINTS[toIdx], routeMode);
      ctx.toast(routesData.source === 'osrm_live' ? 'Route ready.' : 'No signal. Showing a rough distance.', 'info');
      render();
    });
  }

  /* What the map, headings and street list show. Space counts are left out on purpose. */
  const placesShown = () => JSON.stringify([two_wheeler_streets, parking.map((pk) => [pk.id, pk.lot_no, pk.name, pk.lat, pk.lon, pk.capacity_note])]);

  ctx.onParkingChange(() => {
    const before = placesShown();
    parking = (ctx.data.parking || []).filter(isItemPublicVisible);
    two_wheeler_streets = ctx.data.two_wheeler_streets || [];
    if (placesShown() !== before) {
      render();
      return;
    }
    container.querySelector('.lots').innerHTML = lotsHtml();
    bindLots();
  });
  await render();
}
