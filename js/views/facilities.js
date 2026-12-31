/* Public Facilities View — Parking Slot Availability Meter, Hospitals, Pharmacies, Lactation Rooms, Toilets, Police, Transport, Fuel, ATMs, Fire, Water, Help Desks & Other Locations */
import { escapeHtml } from '../api.js';
import { directionsUrl } from '../parked.js';
import {
  getAggregateParkingStats,
  getParkingSlotStats,
  isItemPublicVisible,
  renderSlotMeterHtml,
  sortParkingBySpace,
  statusBadgeMeta,
} from '../store.js';

const BASE_TYPES = [
  ['all', 'All Facilities'],
  ['lactation', 'Lactation Rooms'],
  ['hospital', 'Hospitals & Camps'],
  ['pharmacy', 'Pharmacies (24×7)'],
  ['toilet', 'Public Toilets'],
  ['police', 'Police Stations'],
  ['transport', 'Transport Hubs'],
  ['water', 'Drinking Water'],
  ['fuel', 'Fuel Stations'],
  ['atm', 'ATMs & Banks'],
  ['fire', 'Fire & Rescue'],
  ['helpdesk', 'Help Desks'],
  ['rest', 'Waiting & Care'],
  ['other', 'Other Locations'],
];

function vehicleLabels(types = '') {
  const v = String(types || '').toLowerCase();
  const out = [];
  if (v.includes('heavy')) out.push('Buses');
  if (v.includes('4w') || v.includes('both')) out.push('Cars');
  if (v.includes('2w') || v.includes('both')) out.push('2-Wheelers');
  return out.length ? out.join(' · ') : 'Check signage';
}

function prettyType(t) {
  const found = BASE_TYPES.find(([k]) => k === t);
  if (found) return found[1];
  return String(t || 'other').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function renderFacilities(container, ctx) {
  const facilities = (ctx.data.facilities || []).filter(isItemPublicVisible);
  let parking = (ctx.data.parking || []).filter(isItemPublicVisible);

  // Include any custom categories created by Admin
  const knownKeys = new Set(BASE_TYPES.map(([k]) => k));
  const customTypes = [...new Set(facilities.map((f) => f.type).filter((t) => t && !knownKeys.has(t)))];
  const TYPES = [...BASE_TYPES, ...customTypes.map((t) => [t, prettyType(t)])];

  let activeSection = 'all'; // 'all' | 'parking' | 'water' | 'facilities'
  let activeType = 'all';
  let classFilter = 'all';
  let accessibleOnly = false;
  let slotFilter = 'all'; // 'all' | 'good' | 'warn' | 'full'
  let query = '';

  function draw() {
    const agg = getAggregateParkingStats(parking);
    const known = agg.total > 0;
    const freePct = known ? `${agg.pctAvailable}%` : '—';
    const usedPct = known ? `${agg.pctOccupied}%` : '—';
    const filteredParking = sortParkingBySpace(parking)
      .filter((pk) => {
        if (slotFilter === 'all') return true;
        const s = getParkingSlotStats(pk);
        if (slotFilter === 'good') return s.level === 'good';
        if (slotFilter === 'warn') return s.level === 'warn';
        if (slotFilter === 'full') return s.level === 'full' || s.level === 'critical' || s.level === 'closed';
        return true;
      });

    const q = query.trim().toLowerCase();
    const list = facilities.filter((f) => {
      if (activeType !== 'all' && f.type !== activeType) return false;
      if (classFilter !== 'all' && (f.classification || 'permanent') !== classFilter) return false;
      if (accessibleOnly && !f.accessible) return false;
      if (q && !`${f.name} ${f.address} ${f.type} ${f.accessibility_notes || ''} ${f.verification_source || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const lactationCount = facilities.filter((f) => f.type === 'lactation').length;

    const parkingSectionHtml = `
      <section class="slot-summary-panel" id="parkingSlotsSection" aria-labelledby="parkingSlotsHeading">
        <div class="slot-panel-head">
          <div>
            <div class="eyebrow" style="color:var(--gold)">${ctx.data._parking?.source === 'live' ? 'LIVE ' : ''}PARKING SPACE AVAILABILITY · ${agg.totalLots} ACTIVE LOTS</div>
            <h2 id="parkingSlotsHeading">Parking Space Availability Meter</h2>
            <p>Check available space percentage and occupancy meter across every designated parking lot.</p>
          </div>
          <a class="btn btn-gold btn-sm" href="#/maps">Full Map &amp; QR Codes →</a>
        </div>

        <div class="slot-kpi-grid">
          <div class="slot-kpi">
            <span class="slot-kpi-label">Space Available</span>
            <strong class="slot-kpi-val" style="color:#4ADE80">${freePct}</strong>
            <small>of total parking space</small>
          </div>
          <div class="slot-kpi">
            <span class="slot-kpi-label">Space Occupied</span>
            <strong class="slot-kpi-val" style="color:#FBBF24">${usedPct}</strong>
            <small>currently filled</small>
          </div>
          <div class="slot-kpi">
            <span class="slot-kpi-label">Active Lots</span>
            <strong class="slot-kpi-val">${agg.totalLots}</strong>
            <small>Heavy · Cars · 2W</small>
          </div>
          <div class="slot-kpi">
            <span class="slot-kpi-label">Lot Status</span>
            <strong class="slot-kpi-val" style="font-size:20px">${agg.openLots} Open · ${agg.fullLots} Full</strong>
            <small>${agg.closedLots} closed</small>
          </div>
        </div>

        <div class="slot-overall-meter" role="group" aria-label="Overall parking availability: ${known ? `${agg.pctAvailable}% free` : 'not confirmed'}">
          <div class="slot-overall-labels">
            <span><strong>Overall Free Space Meter:</strong> ${known ? `${agg.pctAvailable}% available · ${agg.pctOccupied}% occupied` : 'Not confirmed right now'}</span>
            <span class="slot-meter-pct" style="background:${agg.color}">${freePct} Available</span>
          </div>
          <div class="slot-meter-track slot-track-lg" role="progressbar" aria-valuenow="${agg.pctAvailable}" aria-valuemin="0" aria-valuemax="100">
            <div class="slot-meter-fill" style="width:${agg.pctAvailable}%;background:${agg.color}"></div>
          </div>
        </div>

        <div class="chip-row" style="margin:12px 0 8px" role="group" aria-label="Filter parking lots by availability">
          <button class="chip slot-chip ${slotFilter === 'all' ? 'active' : ''}" data-slotf="all">All Lots (${parking.length})</button>
          <button class="chip slot-chip ${slotFilter === 'good' ? 'active' : ''}" data-slotf="good">🟢 Space Available</button>
          <button class="chip slot-chip ${slotFilter === 'warn' ? 'active' : ''}" data-slotf="warn">🟠 Filling Up</button>
          <button class="chip slot-chip ${slotFilter === 'full' ? 'active' : ''}" data-slotf="full">🔴 Almost Full / Full / Closed</button>
        </div>

        <div class="lot-slot-grid">
          ${filteredParking.length ? filteredParking.map((pk) => {
            const s = getParkingSlotStats(pk);
            return `
            <article class="lot-slot-card slot-border-${s.level}">
              <div class="lot-slot-top">
                <span class="lot-no-sm">P${escapeHtml(pk.lot_no)}</span>
                <div class="lot-slot-title">
                  <h3>${escapeHtml(pk.name)}</h3>
                  <small>${escapeHtml(pk.zone || '')} · ${escapeHtml(vehicleLabels(pk.vehicle_types))}</small>
                </div>
              </div>
              ${renderSlotMeterHtml(pk)}
              <div class="btn-row" style="margin-top:auto">
                <a class="btn btn-primary btn-sm" href="${escapeHtml(directionsUrl(pk, 'driving'))}" target="_blank" rel="noopener">Drive</a>
                <a class="btn btn-outline btn-sm" href="#/maps?lat=${pk.lat}&lon=${pk.lon}&label=${encodeURIComponent(pk.name)}">Map</a>
              </div>
            </article>`;
          }).join('') : '<div class="notice" style="margin:0;grid-column:1/-1">No parking lots match this availability filter.</div>'}
        </div>
        <p class="slot-disclaimer">Availability is shown as live estimated percentages across designated parking lots (Heavy · Cars · Two-Wheelers). Please confirm final availability with on-site traffic officials.</p>
      </section>
    `;

    const waterPoints = facilities.filter((f) => f.type === 'water');
    const waterSectionHtml = waterPoints.length ? `
      <section aria-labelledby="waterHeading" style="margin-bottom:20px">
        <h2 id="waterHeading" style="margin:0 0 8px;font-family:var(--display);color:var(--navy)">Drinking Water (${waterPoints.length})</h2>
        <div class="card-grid">
          ${waterPoints.map((f) => `
            <article class="card" style="display:flex;flex-direction:column;border-top:4px solid #0284c7">
              ${f.photo_url ? `<img class="fac-card-img" src="${escapeHtml(f.photo_url)}" alt="${escapeHtml(f.name)}" loading="lazy">` : ''}
              <h3>${escapeHtml(f.name)}</h3>
              <p>${escapeHtml(f.address)}</p>
              <div style="font-size:12px;color:var(--ink-soft);margin-bottom:12px"><strong>Hours:</strong> ${escapeHtml(f.hours || 'Verify locally')}</div>
              <div class="btn-row" style="margin-top:auto">
                <a class="btn btn-secondary btn-sm" href="#/maps?lat=${f.lat}&lon=${f.lon}&label=${encodeURIComponent(f.name)}">Map</a>
                <a class="btn btn-primary btn-sm" href="${escapeHtml(f.navigation_url || directionsUrl(f, 'walking'))}" target="_blank" rel="noopener">Walk</a>
              </div>
            </article>`).join('')}
        </div>
      </section>
    ` : '';

    const facilitiesSectionHtml = `
      <section aria-labelledby="facListHeading">
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:8px">
          <h2 id="facListHeading" style="margin:0;font-family:var(--display);color:var(--navy)">Essential Public Facilities (${list.length})</h2>
          ${lactationCount ? `<span class="badge badge-crimson">🤱 ${lactationCount} Lactation Room${lactationCount === 1 ? '' : 's'}</span>` : ''}
        </div>

        <div class="search-bar">
          <input type="search" id="facSearch" placeholder="Search hospital, lactation room, pharmacy, toilet, police, ATM, petrol..." value="${escapeHtml(query)}">
        </div>
        <div class="chip-row">
          ${TYPES.map(([k, lbl]) => {
            const count = k === 'all' ? facilities.length : facilities.filter((f) => f.type === k).length;
            return `<button class="chip ${activeType === k ? 'active' : ''}" data-ftype="${escapeHtml(k)}">${escapeHtml(lbl)}${k === 'lactation' ? ` (${count})` : ''}</button>`;
          }).join('')}
        </div>
        <div class="chip-row" style="margin-top:6px">
          <button class="chip ${classFilter === 'all' ? 'active' : ''}" data-cfilter="all">Permanent &amp; Temporary</button>
          <button class="chip ${classFilter === 'permanent' ? 'active' : ''}" data-cfilter="permanent">Permanent Only</button>
          <button class="chip ${classFilter === 'temporary' ? 'active' : ''}" data-cfilter="temporary">Temporary Arrangements</button>
          <button class="chip ${accessibleOnly ? 'active' : ''}" id="accOnlyBtn">♿ Accessible Only</button>
        </div>

        <div class="card-grid">
          ${list.length ? list.map((f) => {
            const st = statusBadgeMeta(f.status || f.verified_status);
            const isLactation = f.type === 'lactation';
            return `
            <article class="card" style="display:flex;flex-direction:column;${isLactation ? 'border-top:4px solid #db2777' : ''}">
              ${f.photo_url ? `<img class="fac-card-img" src="${escapeHtml(f.photo_url)}" alt="${escapeHtml(f.name)}" loading="lazy">` : ''}
              <div style="display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px">
                <span class="badge ${isLactation ? 'badge-crimson' : 'badge-teal'}">${isLactation ? '🤱 ' : ''}${escapeHtml(prettyType(f.type))}</span>
                <span class="badge ${st.cls}">${escapeHtml(st.label)}</span>
                ${f.classification === 'temporary' ? '<span class="badge badge-gold">Temporary</span>' : ''}
                ${f.accessible ? '<span class="badge badge-ok">♿ Accessible</span>' : ''}
              </div>
              <h3>${escapeHtml(f.name)}</h3>
              <p>${escapeHtml(f.address)}</p>
              <div style="font-size:12px;color:var(--ink-soft);margin-bottom:12px">
                <strong>Hours:</strong> ${escapeHtml(f.hours || 'Verify locally')}<br>
                ${f.accessibility_notes ? `<strong>Access / Amenities:</strong> ${escapeHtml(f.accessibility_notes)}<br>` : ''}
                ${f.verification_source ? `<strong>Source:</strong> ${escapeHtml(f.verification_source)}${f.last_verified ? ` (${escapeHtml(f.last_verified)})` : ''}` : ''}
              </div>
              <div class="btn-row" style="margin-top:auto">
                ${f.phone ? `<a class="btn btn-primary btn-sm" href="tel:${escapeHtml(f.phone)}">Call ${escapeHtml(f.phone)}</a>` : ''}
                <a class="btn btn-secondary btn-sm" href="#/maps?lat=${f.lat}&lon=${f.lon}&label=${encodeURIComponent(f.name)}">Map</a>
                <a class="btn btn-outline btn-sm" href="${escapeHtml(f.navigation_url || directionsUrl(f, 'walking'))}" target="_blank" rel="noopener">Walk</a>
                <a class="btn btn-outline btn-sm" href="${escapeHtml(directionsUrl(f, 'driving'))}" target="_blank" rel="noopener">Drive</a>
              </div>
            </article>
          `;
          }).join('') : `<div class="notice" style="grid-column:1/-1">${
            activeType === 'lactation'
              ? 'No lactation or nursing rooms have been published yet. Please check back later or ask the nearest help desk for assistance.'
              : 'No facilities match your current filter.'
          }</div>`}
        </div>
      </section>
    `;

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <div class="eyebrow">ESSENTIALS, LACTATION &amp; PARKING · ${facilities.length} FACILITIES · ${freePct} SPACE FREE</div>
            <h1>Public Facilities</h1>
            <p>Live parking space meter, hospitals, lactation rooms, 24×7 pharmacies, public toilets, police stations, transport hubs, fuel stations, ATMs, and tourist help desks across Puducherry.</p>
          </div>
          <div class="btn-row">
            <a class="btn btn-danger" href="tel:112">Emergency Call 112</a>
          </div>
        </div>

        <div class="tabs" role="tablist" aria-label="Facilities view sections">
          <button class="tab-btn ${activeSection === 'all' ? 'active' : ''}" data-fsec="all">Overview (Space + Facilities)</button>
          <button class="tab-btn ${activeSection === 'parking' ? 'active' : ''}" data-fsec="parking">Parking Space (${freePct} Free)</button>
          <button class="tab-btn ${activeSection === 'facilities' ? 'active' : ''}" data-fsec="facilities">Facilities &amp; Lactation (${facilities.length})</button>
          ${waterPoints.length ? `<button class="tab-btn ${activeSection === 'water' ? 'active' : ''}" data-fsec="water">Drinking Water (${waterPoints.length})</button>` : ''}
        </div>

        ${activeSection === 'all' || activeSection === 'parking' ? parkingSectionHtml : ''}
        ${activeSection === 'all' || activeSection === 'water' ? waterSectionHtml : ''}
        ${activeSection === 'all' || activeSection === 'facilities' ? facilitiesSectionHtml : ''}
      </div>
    `;

    container.querySelectorAll('[data-fsec]').forEach((b) =>
      b.addEventListener('click', () => { activeSection = b.dataset.fsec; draw(); })
    );
    container.querySelectorAll('[data-slotf]').forEach((b) =>
      b.addEventListener('click', () => { slotFilter = b.dataset.slotf; draw(); })
    );

    const searchInp = container.querySelector('#facSearch');
    if (searchInp) {
      searchInp.addEventListener('input', (e) => {
        query = e.target.value;
        const pos = e.target.selectionStart;
        draw();
        const inp = container.querySelector('#facSearch');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(pos, pos);
        }
      });
    }
    container.querySelectorAll('[data-ftype]').forEach((b) =>
      b.addEventListener('click', () => { activeType = b.dataset.ftype; draw(); })
    );
    container.querySelectorAll('[data-cfilter]').forEach((b) =>
      b.addEventListener('click', () => { classFilter = b.dataset.cfilter; draw(); })
    );
    const accBtn = container.querySelector('#accOnlyBtn');
    if (accBtn) {
      accBtn.addEventListener('click', () => {
        accessibleOnly = !accessibleOnly;
        draw();
      });
    }
  }

  draw();
  ctx.onParkingChange(() => {
    parking = (ctx.data.parking || []).filter(isItemPublicVisible);
    const typing = document.activeElement?.id === 'facSearch' ? document.activeElement.selectionStart : null;
    draw();
    if (typing !== null) {
      const inp = container.querySelector('#facSearch');
      inp?.focus({ preventScroll: true });
      inp?.setSelectionRange(typing, typing);
    }
  });
}
