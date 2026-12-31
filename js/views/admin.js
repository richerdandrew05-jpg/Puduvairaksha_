/* Puduvai Raksha — Full-Control Administrator Dashboard & Access Management */
import { apiAsset, apiRequest, escapeHtml } from '../api.js';
import {
  ROLES,
  authenticate,
  getAuditLog,
  getServerAudit,
  getUsers,
  hasPermission,
  inviteUser,
  loadSession,
  logout,
  recordAudit,
  updateUserAccess,
} from '../auth.js';
import {
  announceUpdate,
  clearLocalLiveState,
  formatIstTimestamp,
  getAggregateParkingStats,
  getParkingSlotStats,
  getSyncConfig,
  publishLocalLiveState,
  publishToRemoteGitHub,
  renderSlotMeterHtml,
  saveSyncConfig,
  statusBadgeMeta,
} from '../store.js';
import { clearVehicleSpace, setVehicleSpace, vehicleSpace, vehicleTypes } from '../vehicle-slots.js';
import { missingHtml } from '../missing.js';
import { directionsUrl, qrUrl } from '../parked.js';
import { renderQRSvg } from '../qrcode.js';

const FACILITY_TYPES = [
  'lactation',
  'hospital',
  'pharmacy',
  'toilet',
  'police',
  'transport',
  'water',
  'fuel',
  'atm',
  'fire',
  'helpdesk',
  'rest',
  'other',
];
const PLACE_CATEGORIES = ['beach', 'heritage', 'hidden', 'food', 'culture', 'event', 'place', 'other'];
const STATUS_OPTS = ['confirmed_operational', 'announced', 'awaiting_confirmation', 'closed', 'cancelled', 'disabled'];

const TYPE_LABELS = {
  lactation: 'Lactation Room',
  hospital: 'Hospital / Camp',
  pharmacy: 'Pharmacy (24×7)',
  toilet: 'Public Toilet',
  police: 'Police Station',
  transport: 'Transport Hub',
  water: 'Drinking Water',
  fuel: 'Fuel Station',
  atm: 'ATM / Bank',
  fire: 'Fire & Rescue',
  helpdesk: 'Help Desk',
  rest: 'Waiting & Care',
  other: 'Other Location',
};

function labelForType(t) {
  return TYPE_LABELS[t] || String(t || 'other').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function readImageCompressed(file, maxWidth = 960, quality = 0.78) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      return reject(new Error('Please choose a valid image file (JPG, PNG, WebP).'));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Image could not be decoded.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* A second box with one row for each vehicle type. Visitors see whichever was saved last: the overall
 * percentage, or these numbers. Until these are saved, every row starts at the overall percentage. */
function splitInputs(pk, types, stats) {
  const space = vehicleSpace(pk);
  return `
                <div class="admin-slot-bar" aria-label="Separate percentages for P${escapeHtml(pk.lot_no)}">
                  <p class="admin-split-note"><b>Each vehicle type separately</b>${space ? ' · visitors see these now' : ''}</p>
                  ${types.map((t) => {
                    const step = (n) => (space ? `<button class="btn btn-outline btn-xs" data-split-delta="${pk.id}:${t.key}:${n}">${n > 0 ? '+' : ''}${n}%</button>` : '');
                    const pct = space ? space.find((x) => x.key === t.key).pct : stats.pctAvailable;
                    return `
                  <div class="admin-split-row">
                    <b>${t.label}</b>
                    ${step(-10)}
                    <input type="number" min="0" max="100" data-split-inp="${pk.id}:${t.key}" value="${pct}" aria-label="${t.label}: free space percentage for P${escapeHtml(pk.lot_no)}">
                    <span>%</span>
                    ${step(10)}
                  </div>`;
                  }).join('')}
                  <button class="btn btn-primary btn-xs" data-split-save="${pk.id}">Save separate numbers</button>
                </div>`;
}

function syncStatusFromSlots(pk) {
  const s = getParkingSlotStats(pk);
  if (pk.availability_status === 'closed') return 'closed';
  if (!s.hasCapacity) return pk.availability_status || 'unknown_no_sensor';
  if (s.available === 0) return 'full';
  if (s.pctAvailable <= 45) return 'filling_up';
  return 'open';
}

function ensureArrays(data) {
  const keys = [
    'parking', 'facilities', 'places', 'announcements', 'shuttle_routes',
    'green_corridors', 'two_wheeler_streets', 'new_year_info', 'traffic_diversions',
    'road_blockings', 'pass_entry_points', 'vehicle_passes', 'church_arrangements',
    'pending_confirmations', 'emergency_contacts', 'dos_list', 'donts_list',
    'what_if_guide', 'flag_risks',
  ];
  keys.forEach((k) => { if (!Array.isArray(data[k])) data[k] = []; });
}

function attachGpsButton(btnId, latInput, lonInput, toastFn) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.addEventListener('click', () => {
    if (!navigator.geolocation) return toastFn('GPS not available on this device.', 'warn');
    btn.disabled = true;
    btn.textContent = 'Getting GPS...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (latInput) latInput.value = pos.coords.latitude.toFixed(6);
        if (lonInput) lonInput.value = pos.coords.longitude.toFixed(6);
        btn.disabled = false;
        btn.textContent = 'Use My GPS';
        toastFn('GPS coordinates captured!', 'ok');
      },
      () => {
        btn.disabled = false;
        btn.textContent = 'Use My GPS';
        toastFn('Location permission denied.', 'warn');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}

function attachImageUploader({ fileId, urlInput, previewId, removeBtnId, toastFn }) {
  const fileEl = document.getElementById(fileId);
  const prevEl = document.getElementById(previewId);
  const remEl = document.getElementById(removeBtnId);

  const syncPreview = () => {
    const val = (urlInput?.value || '').trim();
    if (prevEl) {
      prevEl.src = val;
      prevEl.style.display = val ? 'block' : 'none';
    }
    if (remEl) remEl.style.display = val ? 'inline-flex' : 'none';
  };
  syncPreview();

  urlInput?.addEventListener('input', syncPreview);
  fileEl?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const dataUrl = await readImageCompressed(f);
      urlInput.value = dataUrl;
      syncPreview();
      toastFn('Image uploaded & compressed. Save to publish live.', 'ok');
    } catch (err) {
      toastFn(err.message, 'warn');
    }
  });
  remEl?.addEventListener('click', () => {
    urlInput.value = '';
    if (fileEl) fileEl.value = '';
    syncPreview();
    toastFn('Image removed. Save to publish live.', 'info');
  });
}

export async function renderAdmin(container, ctx) {
  ensureArrays(ctx.data);
  let session = await loadSession();
  let activeTab = 'parking';
  let trafficSubTab = 'arrangements';
  let guideSubTab = 'dos';
  let facSearch = '';
  let facTypeFilter = 'all';
  let placeSearch = '';
  let placeCatFilter = 'all';

  /* Parking as stored in the database, including disabled lots. Loaded from the API, never from this browser. */
  const db = { parking: [], streets: [], streetsVersion: 0, missing: [], error: '' };
  let serverAudit = [];
  let saving = false;

  async function loadDatabase() {
    if (!session) return;
    try {
      if (hasPermission(session, 'parking')) {
        const res = await apiRequest('/api/admin/parking');
        db.parking = res.parking.map((pk) => ({ ...pk, photo_url: apiAsset(pk.photo_url), map_url: apiAsset(pk.map_url) }));
        db.streets = res.two_wheeler_streets;
        db.streetsVersion = res.two_wheeler_streets_version;
      }
      if (hasPermission(session, 'announcements')) db.missing = (await apiRequest('/api/admin/missing')).missing_persons;
      serverAudit = await getServerAudit();
      db.error = '';
    } catch (err) {
      db.error = err.message;
      if (err.status === 401) session = await loadSession();
    }
  }

  /* Runs one or more database changes. The screen shows new values only after the database confirms them. */
  async function saveToDatabase(label, change) {
    if (saving) {
      ctx.toast('Please wait: the previous change is still being saved.', 'warn');
      return false;
    }
    saving = true;
    let problem = '';
    try {
      await change();
    } catch (err) {
      problem = err.status === 409 || err.status === 401 ? err.message : `Not saved: ${err.message}`;
    }
    await loadDatabase();
    saving = false;
    await draw();
    ctx.toast(problem || `Saved and live for all visitors: ${label}`, problem ? 'warn' : 'ok');
    ctx.refreshParking().then(announceUpdate);
    return !problem;
  }

  const putLot = (pk, changes) => apiRequest(`/api/admin/parking/${encodeURIComponent(pk.id)}`, { method: 'PUT', body: { ...pk, ...changes } });
  const putStreets = (streets) => apiRequest('/api/admin/two-wheeler-streets', { method: 'PUT', body: { two_wheeler_streets: streets, version: db.streetsVersion } });

  function saveAndPublish(section, itemName, action, details) {
    try {
      publishLocalLiveState(ctx.data, session.username);
      recordAudit(session.username, session.role, section, itemName, action, details);
      ctx.toast(`Published live: ${action} (${itemName})`, 'ok');
      return true;
    } catch (err) {
      ctx.toast(`Could not save locally (storage may be full — try a smaller photo or export live.json): ${err.message}`, 'warn');
      return false;
    }
  }

  function renderLogin() {
    container.innerHTML = `
      <div class="page-wrap" style="max-width:560px">
        <div class="page-header">
          <div>
            <div class="eyebrow">RESTRICTED OPERATIONS</div>
            <h1>Live Operations Console</h1>
            <p>Sign in with your authorised operator account to update parking slots, locations, lactation rooms, facilities, shuttles, banners, traffic plans, and safety guides.</p>
          </div>
        </div>
        <div class="card">
          <form id="adminLoginForm" class="form-grid">
            <div class="field">
              <label for="admUser">Operator Username</label>
              <input id="admUser" type="text" required autocomplete="username" placeholder="Enter username">
            </div>
            <div class="field">
              <label for="admPass">Passcode</label>
              <input id="admPass" type="password" required autocomplete="current-password" placeholder="Enter passcode">
            </div>
            <div id="admLoginErr" class="notice notice-danger" style="display:none;margin:0"></div>
            <button class="btn btn-primary" type="submit">Sign In to Console</button>
          </form>
        </div>
        <div class="notice notice-info" style="margin-top:14px">
          <strong>Authorised Access Only:</strong> Sign in with credentials issued by the Primary Administrator. If you need access or a passcode reset, contact the Primary Administrator.
        </div>
      </div>
    `;
    container.querySelector('#adminLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const u = container.querySelector('#admUser').value;
      const p = container.querySelector('#admPass').value;
      const res = await authenticate(u, p);
      if (!res.ok) {
        const errEl = container.querySelector('#admLoginErr');
        errEl.textContent = res.error;
        errEl.style.display = 'block';
        return;
      }
      session = res.session;
      activeTab = hasPermission(session, 'parking') ? 'parking' : 'audit';
      await loadDatabase();
      ctx.toast(`Welcome, ${session.name}`, 'ok');
      draw();
    });
  }

  /* ---------------- PARKING EDITOR ---------------- */
  function openParkingEditor(pk = null) {
    const isNew = !pk;
    const maxLot = db.parking.reduce((m, x) => Math.max(m, Number(x.lot_no) || 0), 0);
    const item = pk ? { ...pk } : {
      id: Date.now(),
      lot_no: maxLot + 1,
      name: '',
      zone: '',
      lat: 11.9300,
      lon: 79.8250,
      entrance_lat: 11.9300,
      entrance_lon: 79.8250,
      vehicle_types: '4W,2W',
      total_slots: 100,
      available_slots: 100,
      capacity_heavy: 0,
      capacity_cars: 0,
      capacity_2w: 100,
      capacity_note: '',
      how_to_find: '',
      availability_status: 'open',
      status: 'confirmed_operational',
      photo_url: '',
      photo_caption: '',
      map_url: 'assets/map-puducherry.jpg',
      data_source: 'Official Update',
      last_verified: new Date().toISOString().slice(0, 10),
      expires_at: '',
      qr_url: '',
    };

    ctx.openModal(isNew ? 'ADD PARKING LOT' : `EDIT / RELOCATE P${item.lot_no}`, item.name || 'New Parking Lot', `
      <form id="pkEditForm" class="form-grid">
        <div class="form-row-2">
          <div class="field"><label>Lot #</label><input name="lot_no" type="number" min="1" value="${escapeHtml(item.lot_no)}" required></div>
          <div class="field"><label>Vehicle Types (heavy,4W,2W)</label><input name="vehicle_types" value="${escapeHtml(item.vehicle_types)}"></div>
        </div>
        <div class="field"><label>Lot Name</label><input name="name" value="${escapeHtml(item.name)}" required placeholder="e.g. New Port, Uppalam"></div>
        <div class="field"><label>Zone / Area</label><input name="zone" value="${escapeHtml(item.zone || '')}" placeholder="e.g. South / Uppalam"></div>

        <div class="form-row-2" style="background:#F0F6FA;padding:10px;border-radius:12px;border:1.5px solid #CFE0EA">
          <div class="field"><label>Total Slots Capacity</label><input id="pkTotalInp" name="total_slots" type="number" min="0" value="${escapeHtml(item.total_slots ?? 0)}" required></div>
          <div class="field"><label>Available Slots Now</label><input name="available_slots" type="number" min="0" value="${escapeHtml(item.available_slots ?? item.total_slots ?? 0)}" required></div>
        </div>
        <div class="form-row-2" style="background:#F8FAFC;padding:10px;border-radius:12px;border:1px solid #DCE5EE;grid-template-columns:repeat(3,minmax(0,1fr))">
          <div class="field"><label>Heavy Vehicles</label><input name="capacity_heavy" type="number" min="0" value="${escapeHtml(item.capacity_heavy ?? 0)}"></div>
          <div class="field"><label>Cars (4W)</label><input name="capacity_cars" type="number" min="0" value="${escapeHtml(item.capacity_cars ?? 0)}"></div>
          <div class="field"><label>Two-Wheelers</label><input name="capacity_2w" type="number" min="0" value="${escapeHtml(item.capacity_2w ?? 0)}"></div>
        </div>

        <div class="form-row-2">
          <div class="field"><label>Latitude</label><input id="pkLat" name="lat" type="number" step="any" value="${escapeHtml(item.lat)}" required></div>
          <div class="field"><label>Longitude</label><input id="pkLon" name="lon" type="number" step="any" value="${escapeHtml(item.lon)}" required></div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="pkGpsBtn">Use My GPS</button>
          <a class="btn btn-outline btn-sm" href="https://www.google.com/maps?q=${encodeURIComponent(`${item.lat},${item.lon}`)}" target="_blank" rel="noopener">Check on Map</a>
        </div>
        <div class="form-row-2">
          <div class="field"><label>Vehicle Entrance Lat</label><input name="entrance_lat" type="number" step="any" value="${escapeHtml(item.entrance_lat ?? item.lat)}"></div>
          <div class="field"><label>Vehicle Entrance Lon</label><input name="entrance_lon" type="number" step="any" value="${escapeHtml(item.entrance_lon ?? item.lon)}"></div>
        </div>

        <div class="form-row-2">
          <div class="field"><label>Live Availability Status</label>
            <select name="availability_status">
              <option value="auto">Auto from Slot Count</option>
              ${['open', 'filling_up', 'full', 'closed', 'unknown_no_sensor'].map((s) => `<option value="${s}" ${item.availability_status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Verification Status</label>
            <select name="status">
              ${STATUS_OPTS.map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="field"><label>Parking Charges</label><input name="charges" value="${escapeHtml(item.charges || '')}" placeholder="e.g. Free, or ₹50 per car"></div>
          <div class="field"><label>Operating Hours</label><input name="timings" value="${escapeHtml(item.timings || '')}" placeholder="e.g. 31 Dec morning – 1 Jan"></div>
        </div>
        <div class="field"><label>How to Find / Access Notes</label><input name="how_to_find" value="${escapeHtml(item.how_to_find || '')}"></div>
        <div class="field"><label>Capacity / Shuttle Note</label><input name="capacity_note" value="${escapeHtml(item.capacity_note || '')}"></div>

        <div class="admin-img-box">
          <label style="font-size:13px;font-weight:700;color:var(--navy)">Lot Photo (Upload or URL)</label>
          <input id="pkPhotoFile" type="file" accept="image/*">
          <input id="pkPhotoUrl" name="photo_url" value="${escapeHtml(item.photo_url || '')}" placeholder="https://... or upload above">
          <img id="pkPhotoPreview" class="admin-img-preview" alt="Parking photo preview" style="display:none">
          <div class="btn-row"><button type="button" class="btn btn-danger btn-sm" id="pkPhotoRemove" style="display:none">Delete Photo</button></div>
          <input name="photo_caption" value="${escapeHtml(item.photo_caption || '')}" placeholder="Photo caption (optional)">
        </div>

        <div class="admin-img-box">
          <label style="font-size:13px;font-weight:700;color:var(--navy)">Map Thumbnail Image (Upload or URL)</label>
          <input id="pkMapFile" type="file" accept="image/*">
          <input id="pkMapUrl" name="map_url" value="${escapeHtml(item.map_url || '')}" placeholder="assets/parking/map-p1.jpg or upload">
          <img id="pkMapPreview" class="admin-img-preview" alt="Map preview" style="display:none">
          <div class="btn-row"><button type="button" class="btn btn-danger btn-sm" id="pkMapRemove" style="display:none">Remove Map Image</button></div>
        </div>

        <div class="field"><label>Custom QR Destination URL (optional — defaults to Driving Entrance)</label><input name="qr_url" value="${escapeHtml(item.qr_url || '')}" placeholder="https://www.google.com/maps/dir/..."></div>
        <div class="form-row-2">
          <div class="field"><label>Verification Source</label><input name="data_source" value="${escapeHtml(item.data_source || '')}"></div>
          <div class="field"><label>Expires At (ISO, optional)</label><input name="expires_at" value="${escapeHtml(item.expires_at || '')}" placeholder="2027-01-02T12:00:00+05:30"></div>
        </div>
        <div class="btn-row">
          <button type="submit" class="btn btn-primary">${isNew ? 'Add & Publish Live' : 'Save & Publish Live'}</button>
        </div>
      </form>
    `);

    attachGpsButton('pkGpsBtn', document.getElementById('pkLat'), document.getElementById('pkLon'), ctx.toast);
    attachImageUploader({
      fileId: 'pkPhotoFile',
      urlInput: document.getElementById('pkPhotoUrl'),
      previewId: 'pkPhotoPreview',
      removeBtnId: 'pkPhotoRemove',
      toastFn: ctx.toast,
    });
    attachImageUploader({
      fileId: 'pkMapFile',
      urlInput: document.getElementById('pkMapUrl'),
      previewId: 'pkMapPreview',
      removeBtnId: 'pkMapRemove',
      toastFn: ctx.toast,
    });

    document.getElementById('pkEditForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const capHeavy = Math.max(0, Math.round(Number(fd.get('capacity_heavy')) || 0));
      const capCars = Math.max(0, Math.round(Number(fd.get('capacity_cars')) || 0));
      const cap2w = Math.max(0, Math.round(Number(fd.get('capacity_2w')) || 0));
      const breakdownSum = capHeavy + capCars + cap2w;
      const enteredTotal = Math.max(0, Math.round(Number(fd.get('total_slots')) || 0));
      const totalSlots = enteredTotal || breakdownSum;
      const availSlots = Math.max(0, Math.min(totalSlots || 0, Math.round(Number(fd.get('available_slots')) || 0)));
      const selAvail = String(fd.get('availability_status'));
      const updated = {
        ...item,
        lot_no: Number(fd.get('lot_no')),
        name: String(fd.get('name')).trim(),
        zone: String(fd.get('zone')).trim(),
        lat: parseFloat(fd.get('lat')),
        lon: parseFloat(fd.get('lon')),
        entrance_lat: parseFloat(fd.get('entrance_lat')) || parseFloat(fd.get('lat')),
        entrance_lon: parseFloat(fd.get('entrance_lon')) || parseFloat(fd.get('lon')),
        vehicle_types: String(fd.get('vehicle_types')).trim(),
        capacity_heavy: capHeavy,
        capacity_cars: capCars,
        capacity_2w: cap2w,
        total_slots: totalSlots,
        available_slots: availSlots,
        availability_status: selAvail,
        status: String(fd.get('status')),
        disabled: String(fd.get('status')) === 'disabled',
        charges: String(fd.get('charges')).trim(),
        timings: String(fd.get('timings')).trim(),
        how_to_find: String(fd.get('how_to_find')).trim(),
        capacity_note: String(fd.get('capacity_note')).trim(),
        photo_url: String(fd.get('photo_url')).trim(),
        photo_caption: String(fd.get('photo_caption')).trim(),
        map_url: String(fd.get('map_url')).trim() || 'assets/map-puducherry.jpg',
        qr_url: String(fd.get('qr_url')).trim(),
        data_source: String(fd.get('data_source')).trim(),
        last_verified: new Date().toISOString().slice(0, 10),
        expires_at: String(fd.get('expires_at')).trim(),
      };
      if (selAvail === 'auto') updated.availability_status = syncStatusFromSlots({ ...updated, availability_status: 'open' });
      updated.driving_url = `https://www.google.com/maps/dir/?api=1&destination=${updated.entrance_lat},${updated.entrance_lon}&travelmode=driving`;
      updated.walking_url = `https://www.google.com/maps/dir/?api=1&destination=${updated.lat},${updated.lon}&travelmode=walking`;
      if (!updated.qr_url) updated.qr_url = updated.driving_url;

      const button = e.target.querySelector('[type="submit"]');
      button.disabled = true;
      const saved = await saveToDatabase(updated.name, () => (isNew
        ? apiRequest('/api/admin/parking', { method: 'POST', body: updated })
        : putLot(item, updated)));
      button.disabled = false;
      // On failure the form stays open, so nothing typed is lost.
      if (saved) ctx.closeModal();
      else if (!isNew) item.version = db.parking.find((x) => x.id === item.id)?.version ?? item.version;
    });
  }

  /* ---------------- FACILITY / LACTATION / OTHER EDITOR ---------------- */
  function openFacilityEditor(fac = null, presetType = 'hospital') {
    const isNew = !fac;
    const isPresetLact = isNew && presetType === 'lactation';
    const item = fac ? { ...fac } : {
      id: Date.now(),
      type: presetType,
      name: '',
      address: '',
      phone: '',
      hours: isPresetLact ? '8:00 AM – 10:00 PM' : '24×7',
      lat: 11.9330,
      lon: 79.8320,
      accessible: 1,
      accessibility_notes: isPresetLact ? 'Private nursing space, seating, drinking water' : '',
      classification: 'permanent',
      status: 'confirmed_operational',
      photo_url: '',
      verification_source: 'Officially Verified',
      last_verified: new Date().toISOString().slice(0, 10),
      expires_at: '',
      navigation_url: '',
    };
    const isCustom = !FACILITY_TYPES.includes(item.type);

    ctx.openModal(
      isNew ? (presetType === 'lactation' ? 'ADD LACTATION ROOM' : presetType === 'other' ? 'ADD OTHER LOCATION' : 'ADD FACILITY') : 'EDIT / RELOCATE FACILITY',
      item.name || (presetType === 'lactation' ? 'New Lactation & Baby-Care Room' : 'New Facility'),
      `
      <form id="facEditForm" class="form-grid">
        <div class="form-row-2">
          <div class="field"><label>Category</label>
            <select name="type" id="facTypeSel">
              ${FACILITY_TYPES.map((t) => `<option value="${t}" ${item.type === t ? 'selected' : ''}>${escapeHtml(labelForType(t))}</option>`).join('')}
              <option value="__custom__" ${isCustom ? 'selected' : ''}>Custom Category...</option>
            </select>
          </div>
          <div class="field" id="facCustomTypeWrap" style="display:${isCustom ? 'grid' : 'none'}">
            <label>Custom Category Slug</label>
            <input name="custom_type" value="${escapeHtml(isCustom ? item.type : '')}" placeholder="e.g. ev_charging, lost_found">
          </div>
        </div>
        <div class="field"><label>Facility / Location Name</label><input name="name" value="${escapeHtml(item.name)}" required placeholder="${presetType === 'lactation' ? 'e.g. Promenade Lactation & Baby-Care Pod' : 'e.g. Facility Name'}"></div>
        <div class="field"><label>Complete Address / Landmark</label><input name="address" value="${escapeHtml(item.address)}" required></div>
        <div class="form-row-2">
          <div class="field"><label>Latitude</label><input id="facLat" name="lat" type="number" step="any" value="${escapeHtml(item.lat)}" required></div>
          <div class="field"><label>Longitude</label><input id="facLon" name="lon" type="number" step="any" value="${escapeHtml(item.lon)}" required></div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="facGpsBtn">Use My GPS</button>
        </div>
        <div class="form-row-2">
          <div class="field"><label>Public Phone (if available)</label><input name="phone" value="${escapeHtml(item.phone || '')}"></div>
          <div class="field"><label>Operating Hours</label><input name="hours" value="${escapeHtml(item.hours || '')}"></div>
        </div>
        <div class="form-row-2">
          <div class="field"><label>Classification</label>
            <select name="classification">
              <option value="permanent" ${item.classification === 'permanent' ? 'selected' : ''}>Permanent</option>
              <option value="temporary" ${item.classification === 'temporary' ? 'selected' : ''}>Temporary Arrangement</option>
            </select>
          </div>
          <div class="field"><label>Operational Status</label>
            <select name="status">${STATUS_OPTS.map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          </div>
        </div>
        <div class="form-row-2">
          <div class="field"><label>Wheelchair Accessible?</label>
            <select name="accessible">
              <option value="1" ${item.accessible ? 'selected' : ''}>Yes</option>
              <option value="0" ${!item.accessible ? 'selected' : ''}>No / Unconfirmed</option>
            </select>
          </div>
          <div class="field"><label>Verification Source</label><input name="verification_source" value="${escapeHtml(item.verification_source || '')}" required></div>
        </div>
        <div class="field"><label>Accessibility / Privacy / Amenities Notes</label><input name="accessibility_notes" value="${escapeHtml(item.accessibility_notes || '')}" placeholder="e.g. Private seating, diaper changing table, AC, water"></div>

        <div class="admin-img-box">
          <label style="font-size:13px;font-weight:700;color:var(--navy)">Location Photo (Upload or URL)</label>
          <input id="facPhotoFile" type="file" accept="image/*">
          <input id="facPhotoUrl" name="photo_url" value="${escapeHtml(item.photo_url || '')}" placeholder="https://... or upload image above">
          <img id="facPhotoPreview" class="admin-img-preview" alt="Facility photo preview" style="display:none">
          <div class="btn-row"><button type="button" class="btn btn-danger btn-sm" id="facPhotoRemove" style="display:none">Delete Photo</button></div>
        </div>

        <div class="form-row-2">
          <div class="field"><label>Expires At (temporary, ISO)</label><input name="expires_at" value="${escapeHtml(item.expires_at || '')}" placeholder="2027-01-02T12:00:00+05:30"></div>
          <div class="field"><label>Custom Navigation URL (optional)</label><input name="navigation_url" value="${escapeHtml(item.navigation_url || '')}"></div>
        </div>
        <div class="btn-row"><button type="submit" class="btn btn-primary">${isNew ? 'Add & Publish Live' : 'Save & Publish Live'}</button></div>
      </form>
    `
    );

    const typeSel = document.getElementById('facTypeSel');
    const customWrap = document.getElementById('facCustomTypeWrap');
    typeSel?.addEventListener('change', () => {
      customWrap.style.display = typeSel.value === '__custom__' ? 'grid' : 'none';
    });
    attachGpsButton('facGpsBtn', document.getElementById('facLat'), document.getElementById('facLon'), ctx.toast);
    attachImageUploader({
      fileId: 'facPhotoFile',
      urlInput: document.getElementById('facPhotoUrl'),
      previewId: 'facPhotoPreview',
      removeBtnId: 'facPhotoRemove',
      toastFn: ctx.toast,
    });

    document.getElementById('facEditForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const selType = String(fd.get('type'));
      const finalType = selType === '__custom__'
        ? String(fd.get('custom_type') || 'other').trim().toLowerCase().replace(/\s+/g, '_')
        : selType;
      const updated = {
        ...item,
        type: finalType || 'other',
        name: String(fd.get('name')).trim(),
        address: String(fd.get('address')).trim(),
        lat: parseFloat(fd.get('lat')),
        lon: parseFloat(fd.get('lon')),
        phone: String(fd.get('phone')).trim(),
        hours: String(fd.get('hours')).trim(),
        classification: String(fd.get('classification')),
        status: String(fd.get('status')),
        disabled: String(fd.get('status')) === 'disabled',
        accessible: Number(fd.get('accessible')),
        accessibility_notes: String(fd.get('accessibility_notes')).trim(),
        photo_url: String(fd.get('photo_url')).trim() || undefined,
        verification_source: String(fd.get('verification_source')).trim(),
        last_verified: new Date().toISOString().slice(0, 10),
        expires_at: String(fd.get('expires_at')).trim() || undefined,
        navigation_url: String(fd.get('navigation_url')).trim() || undefined,
      };
      if (isNew) {
        ctx.data.facilities.unshift(updated);
        saveAndPublish('facilities', updated.name, 'add', `${updated.type} (${updated.status})`);
      } else {
        const idx = ctx.data.facilities.findIndex((x) => x.id === item.id);
        if (idx >= 0) ctx.data.facilities[idx] = updated;
        saveAndPublish('facilities', updated.name, 'edit', `Status=${updated.status}, Coords=${updated.lat},${updated.lon}`);
      }
      ctx.closeModal();
      draw();
    });
  }

  /* ---------------- PLACE / OTHER MAP LOCATION EDITOR ---------------- */
  function openPlaceEditor(pl = null) {
    const isNew = !pl;
    const item = pl ? { ...pl } : {
      id: Date.now(),
      category: 'other',
      name: '',
      zone: '',
      lat: 11.9335,
      lon: 79.8335,
      summary: '',
      tips: '',
      best_time: '',
      entry_fee: 'Free',
      accessibility: '',
      photo_url: '',
      status: 'confirmed_operational',
      verified_status: 'confirmed_operational',
    };
    ctx.openModal(isNew ? 'ADD PLACE / MAP LOCATION' : 'EDIT PLACE / LOCATION', item.name || 'New Location', `
      <form id="placeEditForm" class="form-grid">
        <div class="form-row-2">
          <div class="field"><label>Category</label>
            <select name="category">
              ${PLACE_CATEGORIES.map((c) => `<option value="${c}" ${item.category === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Status</label>
            <select name="status">${STATUS_OPTS.map((s) => `<option value="${s}" ${(item.status || item.verified_status) === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          </div>
        </div>
        <div class="field"><label>Location Name</label><input name="name" value="${escapeHtml(item.name)}" required></div>
        <div class="field"><label>Zone / Area</label><input name="zone" value="${escapeHtml(item.zone || '')}" required></div>
        <div class="form-row-2">
          <div class="field"><label>Latitude</label><input id="plLat" name="lat" type="number" step="any" value="${escapeHtml(item.lat)}" required></div>
          <div class="field"><label>Longitude</label><input id="plLon" name="lon" type="number" step="any" value="${escapeHtml(item.lon)}" required></div>
        </div>
        <div class="btn-row"><button type="button" class="btn btn-secondary btn-sm" id="plGpsBtn">Use My GPS</button></div>
        <div class="field"><label>Summary / Description</label><textarea name="summary" rows="2">${escapeHtml(item.summary || '')}</textarea></div>
        <div class="field"><label>Visitor Tips</label><input name="tips" value="${escapeHtml(item.tips || '')}"></div>
        <div class="form-row-2">
          <div class="field"><label>Best Time</label><input name="best_time" value="${escapeHtml(item.best_time || '')}"></div>
          <div class="field"><label>Entry Fee</label><input name="entry_fee" value="${escapeHtml(item.entry_fee || '')}"></div>
        </div>
        <div class="field"><label>Accessibility</label><input name="accessibility" value="${escapeHtml(item.accessibility || '')}"></div>
        <div class="admin-img-box">
          <label style="font-size:13px;font-weight:700;color:var(--navy)">Location Photo (Upload or URL)</label>
          <input id="plPhotoFile" type="file" accept="image/*">
          <input id="plPhotoUrl" name="photo_url" value="${escapeHtml(item.photo_url || '')}" placeholder="https://... or upload image">
          <img id="plPhotoPreview" class="admin-img-preview" alt="Place photo" style="display:none">
          <div class="btn-row"><button type="button" class="btn btn-danger btn-sm" id="plPhotoRemove" style="display:none">Delete Photo</button></div>
        </div>
        <div class="btn-row"><button type="submit" class="btn btn-primary">${isNew ? 'Add & Publish Live' : 'Save & Publish Live'}</button></div>
      </form>
    `);
    attachGpsButton('plGpsBtn', document.getElementById('plLat'), document.getElementById('plLon'), ctx.toast);
    attachImageUploader({
      fileId: 'plPhotoFile',
      urlInput: document.getElementById('plPhotoUrl'),
      previewId: 'plPhotoPreview',
      removeBtnId: 'plPhotoRemove',
      toastFn: ctx.toast,
    });
    document.getElementById('placeEditForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const updated = {
        ...item,
        category: String(fd.get('category')),
        name: String(fd.get('name')).trim(),
        zone: String(fd.get('zone')).trim(),
        lat: parseFloat(fd.get('lat')),
        lon: parseFloat(fd.get('lon')),
        summary: String(fd.get('summary')).trim(),
        tips: String(fd.get('tips')).trim(),
        best_time: String(fd.get('best_time')).trim(),
        entry_fee: String(fd.get('entry_fee')).trim(),
        accessibility: String(fd.get('accessibility')).trim(),
        photo_url: String(fd.get('photo_url')).trim() || undefined,
        status: String(fd.get('status')),
        verified_status: String(fd.get('status')),
        disabled: String(fd.get('status')) === 'disabled',
      };
      if (isNew) {
        ctx.data.places.unshift(updated);
        saveAndPublish('places', updated.name, 'add', `${updated.category} @ ${updated.lat},${updated.lon}`);
      } else {
        const idx = ctx.data.places.findIndex((x) => x.id === item.id);
        if (idx >= 0) ctx.data.places[idx] = updated;
        saveAndPublish('places', updated.name, 'edit', `${updated.lat},${updated.lon}`);
      }
      ctx.closeModal();
      draw();
    });
  }

  /* ---------------- ANNOUNCEMENT EDITOR ---------------- */
  function openAnnouncementEditor(ann = null) {
    const isNew = !ann;
    const item = ann ? { ...ann } : {
      id: Date.now(),
      severity: 'advisory',
      title: { en: '' },
      body: { en: '' },
      status: 'confirmed_operational',
      verification_source: 'Puduvai Raksha Operations',
      last_verified: new Date().toISOString().slice(0, 10),
      expires_at: '',
      created_at: new Date().toISOString(),
    };
    const titleEn = typeof item.title === 'object' ? (item.title.en || '') : (item.title || '');
    const bodyEn = typeof item.body === 'object' ? (item.body.en || '') : (item.body || '');

    ctx.openModal(isNew ? 'NEW ANNOUNCEMENT' : 'EDIT ANNOUNCEMENT', titleEn || 'Public Banner', `
      <form id="annEditForm" class="form-grid">
        <div class="form-row-2">
          <div class="field"><label>Severity</label>
            <select name="severity">
              <option value="alert" ${item.severity === 'alert' ? 'selected' : ''}>Alert (Red)</option>
              <option value="advisory" ${item.severity === 'advisory' ? 'selected' : ''}>Advisory (Amber)</option>
              <option value="info" ${item.severity === 'info' ? 'selected' : ''}>Info (Teal)</option>
            </select>
          </div>
          <div class="field"><label>Status</label>
            <select name="status">${STATUS_OPTS.map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          </div>
        </div>
        <div class="field"><label>Title (English)</label><input name="title" value="${escapeHtml(titleEn)}" required></div>
        <div class="field"><label>Message Body (English)</label><textarea name="body" rows="3" required>${escapeHtml(bodyEn)}</textarea></div>
        <div class="form-row-2">
          <div class="field"><label>Source</label><input name="verification_source" value="${escapeHtml(item.verification_source || '')}"></div>
          <div class="field"><label>Expires At (ISO, optional)</label><input name="expires_at" value="${escapeHtml(item.expires_at || '')}" placeholder="2027-01-02T12:00:00+05:30"></div>
        </div>
        <div class="btn-row"><button type="submit" class="btn btn-primary">${isNew ? 'Publish Banner Live' : 'Update Banner Live'}</button></div>
      </form>
    `);

    document.getElementById('annEditForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const updated = {
        ...item,
        severity: String(fd.get('severity')),
        title: { ...(typeof item.title === 'object' ? item.title : {}), en: String(fd.get('title')).trim() },
        body: { ...(typeof item.body === 'object' ? item.body : {}), en: String(fd.get('body')).trim() },
        status: String(fd.get('status')),
        disabled: String(fd.get('status')) === 'disabled',
        verification_source: String(fd.get('verification_source')).trim(),
        last_verified: new Date().toISOString().slice(0, 10),
        expires_at: String(fd.get('expires_at')).trim() || undefined,
      };
      if (isNew) {
        ctx.data.announcements.unshift(updated);
        saveAndPublish('announcements', updated.title.en, 'add', updated.severity);
      } else {
        const idx = ctx.data.announcements.findIndex((x) => x.id === item.id);
        if (idx >= 0) ctx.data.announcements[idx] = updated;
        saveAndPublish('announcements', updated.title.en, 'edit', updated.status);
      }
      ctx.closeModal();
      draw();
    });
  }

    /* ---------------- SHUTTLE ROUTE EDITOR ---------------- */
  function openShuttleEditor(rt = null) {
    const isNew = !rt;
    const item = rt ? { ...rt, stops: [...(rt.stops || [])] } : {
      id: `line-${Date.now()}`,
      name: '',
      color: '#0B6B82',
      corridor: '',
      buses_note: '',
      full_path: '',
      status: 'confirmed_operational',
      live_gps_url: '',
      live_bus_label: '',
      live_lat: '',
      live_lon: '',
      stops: [{ name: 'Stop 1', lat: 11.9328, lon: 79.8321 }],
    };
    const stopsText = item.stops.map((s) => `${s.name} | ${s.lat} | ${s.lon}`).join('\n');

    ctx.openModal(isNew ? 'ADD SHUTTLE ROUTE' : 'EDIT SHUTTLE ROUTE & GPS', item.name || 'New Shuttle Line', `
      <form id="shEditForm" class="form-grid">
        <div class="form-row-2">
          <div class="field"><label>Route Name</label><input name="name" value="${escapeHtml(item.name)}" required></div>
          <div class="field"><label>Line Color</label><input name="color" type="color" value="${escapeHtml(item.color || '#0B6B82')}"></div>
        </div>
        <div class="field"><label>Corridor</label><input name="corridor" value="${escapeHtml(item.corridor || '')}" required></div>
        <div class="field"><label>Bus / Timing Note</label><input name="buses_note" value="${escapeHtml(item.buses_note || '')}"></div>
        <div class="field"><label>Full Loop Description</label><textarea name="full_path" rows="2">${escapeHtml(item.full_path || '')}</textarea></div>
        <div class="field"><label>Operational Status</label>
          <select name="status">${STATUS_OPTS.map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        </div>

        <div style="background:#EFF7FA;border:1.5px solid #B7DCE6;border-radius:12px;padding:10px;display:grid;gap:8px">
          <strong style="font-size:13px;color:var(--navy)">Live GPS Tracking Link (Optional)</strong>
          <div class="field"><label>Live GPS Feed URL or Google Maps Share Link</label><input name="live_gps_url" value="${escapeHtml(item.live_gps_url || '')}" placeholder="https://... (JSON {lat,lon} feed or Google Maps live link)"></div>
          <div class="field"><label>Live Bus / Vehicle Label</label><input name="live_bus_label" value="${escapeHtml(item.live_bus_label || '')}" placeholder="e.g. PRTC EV #04"></div>
          <div class="form-row-2">
            <div class="field"><label>Live Latitude</label><input id="shLiveLat" name="live_lat" type="number" step="any" value="${escapeHtml(item.live_lat ?? '')}" placeholder="11.9250"></div>
            <div class="field"><label>Live Longitude</label><input id="shLiveLon" name="live_lon" type="number" step="any" value="${escapeHtml(item.live_lon ?? '')}" placeholder="79.8309"></div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary btn-sm" id="shGpsBtn">Use My GPS</button>
            <button type="button" class="btn btn-outline btn-sm" id="shClearGpsBtn">Clear GPS</button>
          </div>
        </div>

        <div class="field">
          <label>Stops (one per line: <code>Name | Lat | Lon</code>)</label>
          <textarea name="stops_text" rows="5" required>${escapeHtml(stopsText)}</textarea>
        </div>
        <button class="btn btn-primary" type="submit">${isNew ? 'Add Route & Publish' : 'Save Route & Publish'}</button>
      </form>
    `);

    attachGpsButton('shGpsBtn', document.getElementById('shLiveLat'), document.getElementById('shLiveLon'), ctx.toast);
    document.getElementById('shClearGpsBtn')?.addEventListener('click', () => {
      document.getElementById('shLiveLat').value = '';
      document.getElementById('shLiveLon').value = '';
      ctx.toast('Cleared live coordinates — save to publish.', 'info');
    });

    document.getElementById('shEditForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const stops = String(fd.get('stops_text'))
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name, lat, lon] = line.split('|').map((x) => x.trim());
          return { name: name || 'Stop', lat: parseFloat(lat) || 11.9328, lon: parseFloat(lon) || 79.8321 };
        });
      const rawLat = String(fd.get('live_lat') || '').trim();
      const rawLon = String(fd.get('live_lon') || '').trim();
      const liveLat = rawLat !== '' && Number.isFinite(parseFloat(rawLat)) ? parseFloat(rawLat) : undefined;
      const liveLon = rawLon !== '' && Number.isFinite(parseFloat(rawLon)) ? parseFloat(rawLon) : undefined;
      const liveUrl = String(fd.get('live_gps_url') || '').trim();
      const updated = {
        ...item,
        name: String(fd.get('name')).trim(),
        color: String(fd.get('color')),
        corridor: String(fd.get('corridor')).trim(),
        buses_note: String(fd.get('buses_note')).trim(),
        full_path: String(fd.get('full_path')).trim(),
        status: String(fd.get('status')),
        live_gps_url: liveUrl || undefined,
        live_bus_label: String(fd.get('live_bus_label') || '').trim() || undefined,
        live_lat: liveLat,
        live_lon: liveLon,
        live_updated_at: liveLat !== undefined && liveLon !== undefined ? new Date().toISOString() : item.live_updated_at,
        stops,
        last_verified: new Date().toISOString().slice(0, 10),
      };
      if (isNew) {
        ctx.data.shuttle_routes.push(updated);
        saveAndPublish('shuttles', updated.name, 'add', `${stops.length} stops`);
      } else {
        const idx = ctx.data.shuttle_routes.findIndex((x) => x.id === item.id);
        if (idx >= 0) ctx.data.shuttle_routes[idx] = updated;
        saveAndPublish('shuttles', updated.name, 'edit', `${stops.length} stops · ${updated.status}${liveUrl ? ' · GPS linked' : ''}`);
      }
      ctx.closeModal();
      draw();
    });
  }

  /* ---------------- MISSING PERSON EDITOR ---------------- */
  function openMissingEditor(person = null) {
    const p = person || { contact: '112' };
    const field = (label, name, attrs = '', hint = '') => `<div class="field"><label for="mp_${name}">${label}</label><input id="mp_${name}" name="${name}" value="${escapeHtml(p[name] || '')}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</div>`;
    ctx.openModal(person ? 'EDIT ALERT' : 'NEW ALERT', 'Missing person', `
      <form id="mpForm" class="form-grid">
        ${field('Name', 'name', 'required maxlength="80"', 'For a child, the first name is enough.')}
        <div class="form-row-2">${field('Age', 'age', 'maxlength="20" placeholder="e.g. 8 years"')}${field('Gender', 'gender', 'maxlength="20"')}</div>
        <div class="field"><label for="mp_description">Clothes and other details</label><textarea id="mp_description" name="description" rows="3" required maxlength="400" placeholder="e.g. Red shirt, blue jeans, speaks Tamil">${escapeHtml(p.description || '')}</textarea></div>
        <div class="form-row-2">${field('Last seen at', 'last_seen', 'required maxlength="200" placeholder="e.g. Near Gandhi statue"')}${field('Time last seen', 'seen_at', 'maxlength="60" placeholder="e.g. 10:30 PM"')}</div>
        ${field('Phone number to call', 'contact', 'required inputmode="tel" maxlength="17"', 'Use a police number. Do not put a family member’s number on a public page.')}
        <div class="field"><label for="mp_photo">Photo${p.photo_url ? ' (leave empty to keep the current photo)' : ''}</label><input id="mp_photo" type="file" accept="image/*"></div>
        ${p.photo_url ? '<label><input type="checkbox" name="remove_photo"> Remove the current photo</label>' : ''}
        <div class="field"><label for="mp_hours">Show for</label><select id="mp_hours" name="hours">${[[6, '6 hours'], [12, '12 hours'], [24, '24 hours'], [48, '48 hours']].map(([h, l]) => `<option value="${h}" ${h === 12 ? 'selected' : ''}>${l} from now</option>`).join('')}</select></div>
        <label><input type="checkbox" name="confirmed" required> The police have checked this report, and the family agrees to show it publicly.</label>
        <div class="btn-row"><button type="submit" class="btn btn-danger">${person ? 'Save changes' : 'Show on home page now'}</button></div>
      </form>`);
    document.getElementById('mpForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(['name', 'age', 'gender', 'description', 'last_seen', 'seen_at', 'contact'].map((k) => [k, String(fd.get(k) || '')]));
      Object.assign(body, { hours: Number(fd.get('hours')), confirmed: fd.get('confirmed') === 'on', version: p.version });
      const button = e.target.querySelector('[type="submit"]');
      const file = document.getElementById('mp_photo').files[0];
      button.disabled = true;
      try {
        if (file) body.photo = await readImageCompressed(file, 720);
        else if (fd.get('remove_photo')) body.photo = '';
      } catch (err) {
        ctx.toast(err.message, 'warn');
        button.disabled = false;
        return;
      }
      const saved = await saveToDatabase('missing person alert', () => apiRequest(`/api/admin/missing${person ? `/${p.id}` : ''}`, { method: person ? 'PUT' : 'POST', body }));
      button.disabled = false;
      if (saved) ctx.closeModal();
      else if (person) p.version = db.missing.find((x) => x.id === p.id)?.version ?? p.version;
    });
  }

  /* ---------------- RENDER DASHBOARD ---------------- */
  async function draw() {
    if (!session) return renderLogin();

    const perms = {
      parking: hasPermission(session, 'parking'),
      facilities: hasPermission(session, 'facilities'),
      places: hasPermission(session, 'places'),
      announcements: hasPermission(session, 'announcements'),
      missing: hasPermission(session, 'announcements'),
      shuttles: hasPermission(session, 'shuttles'),
      traffic_emg: hasPermission(session, 'newyear') || hasPermission(session, 'emergency'),
      guides: hasPermission(session, 'guides') || hasPermission(session, 'facilities'),
      publish: hasPermission(session, 'publish'),
      users: hasPermission(session, 'users'),
      audit: true,
    };

    if (!perms[activeTab]) {
      const firstAllowed = Object.keys(perms).find((k) => perms[k]);
      activeTab = firstAllowed || 'audit';
    }

    let users = [];
    if (perms.users && activeTab === 'users') {
      try { users = await getUsers(); } catch (err) { ctx.toast(err.message, 'warn'); }
    }
    const audit = [...serverAudit, ...getAuditLog()].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
    const canDeleteLots = session.role === 'primary_admin';
    const syncCfg = getSyncConfig();
    const aggSlots = getAggregateParkingStats(db.parking);
    const lactationCount = ctx.data.facilities.filter((f) => f.type === 'lactation').length;

    let body = '';

    /* TAB: PARKING & SLOTS */
    if (activeTab === 'parking' && perms.parking) {
      body = `
        ${db.error ? `<div class="notice notice-danger">Parking could not be loaded from the database: ${escapeHtml(db.error)} <button class="btn btn-outline btn-sm" id="reloadParkingBtn">Try again</button></div>` : ''}
        <div class="slot-overall-meter slot-overall-light">
          <div class="slot-overall-labels">
            <span><strong>Overall Parking Space:</strong> ${aggSlots.pctAvailable}% free · ${aggSlots.pctOccupied}% occupied across ${aggSlots.totalLots} active lots</span>
            <span class="slot-meter-pct" style="background:${aggSlots.color}">${aggSlots.pctAvailable}% Free</span>
          </div>
          <div class="slot-meter-track slot-track-lg">
            <div class="slot-meter-fill" style="width:${aggSlots.pctAvailable}%;background:${aggSlots.color}"></div>
          </div>
        </div>

        <div class="btn-row" style="margin-bottom:12px">
          <button class="btn btn-primary btn-sm" id="addParkingBtn">+ Add Parking Lot</button>
          <button class="btn btn-secondary btn-sm" id="resetAllSlotsOpenBtn">Set All Lots Open (100% Free)</button>
        </div>

        <div class="card-grid">
          ${db.parking.map((pk) => {
            const st = statusBadgeMeta(pk.disabled ? 'disabled' : pk.status);
            const s = getParkingSlotStats(pk);
            const types = vehicleTypes(pk);
            return `
              <article class="card">
                <div style="display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px">
                  <span class="badge badge-navy">P${escapeHtml(pk.lot_no)}</span>
                  <span class="badge ${st.cls}">${st.label}</span>
                  <span class="badge badge-muted">${escapeHtml(pk.availability_status || 'n/a')}</span>
                </div>
                ${pk.photo_url ? `<img class="fac-card-img" style="height:110px" src="${escapeHtml(pk.photo_url)}" alt="${escapeHtml(pk.name)}">` : ''}
                <h3 style="margin:4px 0">${escapeHtml(pk.name)}</h3>
                <p style="font-size:12.5px;margin:0 0 8px">${escapeHtml(pk.lat)}, ${escapeHtml(pk.lon)} · ${escapeHtml(pk.zone || '')}</p>
                ${renderSlotMeterHtml(pk, { compact: true, ownTime: true })}

                <div class="admin-slot-bar" aria-label="Quick space percentage update for P${escapeHtml(pk.lot_no)}">
                  ${types.length > 1 ? `<p class="admin-split-note"><b>Overall</b>${vehicleSpace(pk) || s.level === 'closed' ? '' : ' · visitors see this now'}</p>` : ''}
                  <button class="btn btn-outline btn-xs" data-slot-delta="${pk.id}:-10">-10%</button>
                  <button class="btn btn-outline btn-xs" data-slot-delta="${pk.id}:-5">-5%</button>
                  <input type="number" min="0" max="100" data-slot-pct-inp="${pk.id}" value="${s.level === 'closed' ? 0 : s.pctAvailable}" title="Available space percentage" aria-label="Available space percentage">
                  <span>%</span>
                  <button class="btn btn-outline btn-xs" data-slot-delta="${pk.id}:5">+5%</button>
                  <button class="btn btn-outline btn-xs" data-slot-delta="${pk.id}:10">+10%</button>
                  <button class="btn btn-primary btn-xs" data-slot-save="${pk.id}">Save</button>
                  <button class="btn btn-danger btn-xs" data-slot-preset="${pk.id}:full">Full</button>
                  <button class="btn btn-secondary btn-xs" data-slot-preset="${pk.id}:open">Empty</button>
                  <button class="btn btn-navy btn-xs" data-slot-preset="${pk.id}:closed">Close</button>
                </div>
                ${types.length > 1 ? splitInputs(pk, types, s) : ''}

                <div class="btn-row">
                  <button class="btn btn-primary btn-sm" data-edit-pk="${pk.id}">Edit / Photo / QR</button>
                  <button class="btn btn-secondary btn-sm" data-qr-pk="${pk.id}">QR</button>
                  <button class="btn btn-outline btn-sm" data-toggle-pk="${pk.id}">${pk.disabled ? 'Restore' : 'Disable'}</button>
                  ${canDeleteLots ? `<button class="btn btn-danger btn-sm" data-del-pk="${pk.id}">Delete</button>` : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>

        <section class="card" style="margin-top:20px">
          <h3>Two-Wheeler Parking Streets (${db.streets.length})</h3>
          <div style="display:grid;gap:6px;margin-bottom:10px">
            ${db.streets.map((st, idx) => `
              <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <span><strong>${idx + 1}.</strong> ${escapeHtml(st)}</span>
                <button class="btn btn-danger btn-sm" data-del-2w="${idx}">Delete</button>
              </div>
            `).join('')}
          </div>
          <form id="add2wForm" class="admin-toolbar" style="margin:0">
            <input name="street" type="search" required placeholder="Add two-wheeler parking street name...">
            <button class="btn btn-primary btn-sm" type="submit">+ Add Street</button>
          </form>
        </section>
      `;
    }

    /* TAB: FACILITIES, LACTATION & OTHER LOCATIONS */
    else if (activeTab === 'facilities' && perms.facilities) {
      const allFacTypes = [...new Set([...FACILITY_TYPES, ...ctx.data.facilities.map((f) => f.type).filter(Boolean)])];
      const q = facSearch.trim().toLowerCase();
      const filteredFac = ctx.data.facilities.filter((f) => {
        if (facTypeFilter !== 'all' && f.type !== facTypeFilter) return false;
        if (q && !`${f.name} ${f.address} ${f.type} ${f.accessibility_notes || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });
      body = `
        <div class="btn-row" style="margin-bottom:12px">
          <button class="btn btn-primary btn-sm" id="addFacBtn">+ Add Facility</button>
          <button class="btn btn-crimson btn-sm" id="addLactBtn">🤱 + Add Lactation Room (${lactationCount})</button>
          <button class="btn btn-secondary btn-sm" id="addOtherFacBtn">+ Add Other Location</button>
        </div>
        <div class="admin-toolbar">
          <input type="search" id="admFacSearch" placeholder="Search facility, lactation room, address..." value="${escapeHtml(facSearch)}">
          <select id="admFacTypeFilter">
            <option value="all" ${facTypeFilter === 'all' ? 'selected' : ''}>All Categories (${ctx.data.facilities.length})</option>
            ${allFacTypes.map((t) => `<option value="${escapeHtml(t)}" ${facTypeFilter === t ? 'selected' : ''}>${escapeHtml(labelForType(t))} (${ctx.data.facilities.filter((f) => f.type === t).length})</option>`).join('')}
          </select>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Name &amp; Photo</th><th>Category</th><th>Type</th><th>Status</th><th>Coords</th><th>Actions</th></tr></thead>
            <tbody>
              ${filteredFac.length ? filteredFac.map((f) => {
                const st = statusBadgeMeta(f.disabled ? 'disabled' : f.status);
                return `
                  <tr>
                    <td>
                      <div style="display:flex;gap:8px;align-items:center">
                        ${f.photo_url ? `<img src="${escapeHtml(f.photo_url)}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px;flex-shrink:0">` : ''}
                        <div><strong>${escapeHtml(f.name)}</strong><br><small>${escapeHtml(f.address)}</small></div>
                      </div>
                    </td>
                    <td><span class="badge ${f.type === 'lactation' ? 'badge-crimson' : 'badge-teal'}">${escapeHtml(labelForType(f.type))}</span></td>
                    <td>${escapeHtml(f.classification || 'permanent')}</td>
                    <td><span class="badge ${st.cls}">${st.label}</span></td>
                    <td><small>${escapeHtml(f.lat)}, ${escapeHtml(f.lon)}</small></td>
                    <td>
                      <div class="btn-row">
                        <button class="btn btn-primary btn-sm" data-edit-fac="${f.id}">Edit</button>
                        <button class="btn btn-outline btn-sm" data-toggle-fac="${f.id}">${f.disabled ? 'Restore' : 'Disable'}</button>
                        <button class="btn btn-outline btn-sm" data-expire-fac="${f.id}">Expire</button>
                        <button class="btn btn-danger btn-sm" data-del-fac="${f.id}">Del</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="6">No facilities match your filter. Click "+ Add Lactation Room" or "+ Add Facility" above to create one.</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
    }

    /* TAB: PLACES & MAP LOCATIONS */
    else if (activeTab === 'places' && perms.places) {
      const q = placeSearch.trim().toLowerCase();
      const filteredPlaces = ctx.data.places.filter((p) => {
        if (placeCatFilter !== 'all' && p.category !== placeCatFilter) return false;
        if (q && !`${p.name} ${p.zone} ${p.category} ${p.summary || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });
      body = `
        <div class="btn-row" style="margin-bottom:12px">
          <button class="btn btn-primary btn-sm" id="addPlaceBtn">+ Add Map Location / Attraction</button>
        </div>
        <div class="admin-toolbar">
          <input type="search" id="admPlaceSearch" placeholder="Search places, beaches, heritage, other locations..." value="${escapeHtml(placeSearch)}">
          <select id="admPlaceCatFilter">
            <option value="all">All Categories (${ctx.data.places.length})</option>
            ${PLACE_CATEGORIES.map((c) => `<option value="${c}" ${placeCatFilter === c ? 'selected' : ''}>${c} (${ctx.data.places.filter((p) => p.category === c).length})</option>`).join('')}
          </select>
        </div>
        <div class="card-grid">
          ${filteredPlaces.map((p) => {
            const st = statusBadgeMeta(p.disabled ? 'disabled' : (p.status || p.verified_status));
            return `
              <article class="card">
                ${p.photo_url ? `<img class="fac-card-img" style="height:120px" src="${escapeHtml(p.photo_url)}" alt="${escapeHtml(p.name)}">` : ''}
                <div style="display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px">
                  <span class="badge badge-teal">${escapeHtml(p.category)}</span>
                  <span class="badge ${st.cls}">${st.label}</span>
                </div>
                <h3>${escapeHtml(p.name)}</h3>
                <p style="font-size:12.5px;margin:0 0 8px">${escapeHtml(p.zone || '')} · ${escapeHtml(p.lat)}, ${escapeHtml(p.lon)}</p>
                <div class="btn-row">
                  <button class="btn btn-primary btn-sm" data-edit-place="${p.id}">Edit / Move / Photo</button>
                  <button class="btn btn-outline btn-sm" data-toggle-place="${p.id}">${p.disabled ? 'Restore' : 'Disable'}</button>
                  <button class="btn btn-danger btn-sm" data-del-place="${p.id}">Delete</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `;
    }

    /* TAB: ANNOUNCEMENTS / BANNERS */
    else if (activeTab === 'announcements' && perms.announcements) {
      body = `
        <div class="btn-row" style="margin-bottom:12px">
          <button class="btn btn-primary btn-sm" id="addAnnBtn">+ New Announcement Banner</button>
        </div>
        <div class="card-grid">
          ${ctx.data.announcements.map((a) => {
            const title = typeof a.title === 'object' ? a.title.en : a.title;
            const btxt = typeof a.body === 'object' ? a.body.en : a.body;
            const st = statusBadgeMeta(a.disabled ? 'disabled' : a.status);
            return `
              <article class="card">
                <div style="display:flex;justify-content:space-between;gap:6px;margin-bottom:6px">
                  <span class="badge badge-navy">${escapeHtml(a.severity)}</span>
                  <span class="badge ${st.cls}">${st.label}</span>
                </div>
                <h3>${escapeHtml(title)}</h3>
                <p style="font-size:13px">${escapeHtml(btxt)}</p>
                <div class="btn-row">
                  <button class="btn btn-primary btn-sm" data-edit-ann="${a.id}">Edit</button>
                  <button class="btn btn-outline btn-sm" data-toggle-ann="${a.id}">${a.disabled ? 'Restore' : 'Disable'}</button>
                  <button class="btn btn-danger btn-sm" data-del-ann="${a.id}">Delete</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `;
    }

    /* TAB: MISSING PERSONS (database) */
    else if (activeTab === 'missing' && perms.missing) {
      body = `
        ${db.error ? `<div class="notice notice-danger">Could not load from the database: ${escapeHtml(db.error)}</div>` : ''}
        <div class="notice notice-info">Alerts show at the top of the home page for every visitor. When the person is found, press <strong>Found, remove</strong>: the name, details and photo are deleted.</div>
        <div class="btn-row" style="margin-bottom:12px"><button class="btn btn-danger btn-sm" id="addMissingBtn">+ New Missing Person Alert</button></div>
        <div class="card-grid">${db.missing.map((p) => `
          <div>${missingHtml([p], 'en')}
            <p style="font-size:13px;margin:8px 0">Removed automatically: ${escapeHtml(formatIstTimestamp(p.expires_at))}</p>
            <div class="btn-row">
              <button class="btn btn-primary btn-sm" data-found-mp="${p.id}">Found, remove</button>
              <button class="btn btn-outline btn-sm" data-edit-mp="${p.id}">Edit</button>
              <button class="btn btn-outline btn-sm" data-del-mp="${p.id}">Remove (mistake)</button>
            </div></div>`).join('') || '<p>No alerts are shown now.</p>'}</div>`;
    }

    /* TAB: SHUTTLES & GREEN CORRIDORS */
    else if (activeTab === 'shuttles' && perms.shuttles) {
      body = `
        <div class="btn-row" style="margin-bottom:12px">
          <button class="btn btn-primary btn-sm" id="addShuttleBtn">+ Add Shuttle Route</button>
        </div>
        <div class="card-grid">
          ${ctx.data.shuttle_routes.map((r) => {
            const hasCoords = typeof r.live_lat === 'number' && typeof r.live_lon === 'number';
            const hasGps = hasCoords || Boolean(r.live_gps_url);
            const isBroadcasting = window.__prShuttleWatchRoute === r.id;
            return `
            <article class="card" style="border-top:5px solid ${escapeHtml(r.color || '#0B6B82')}">
              <div style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start;flex-wrap:wrap">
                <h3 style="margin:0">${escapeHtml(r.name)}</h3>
                ${isBroadcasting ? '<span class="badge badge-danger">● Broadcasting GPS</span>' : (hasGps ? '<span class="badge badge-ok">GPS Linked</span>' : '<span class="badge badge-muted">No GPS Link</span>')}
              </div>
              <p style="font-size:13px">${escapeHtml(r.corridor)} · ${(r.stops || []).length} stops<br><small>${escapeHtml(r.buses_note || '')}</small></p>
              ${hasCoords ? `<p style="font-size:12px;margin:0 0 8px;color:var(--ok)"><strong>Live Pos:</strong> ${r.live_lat.toFixed(5)}, ${r.live_lon.toFixed(5)} ${r.live_updated_at ? `(${escapeHtml(formatIstTimestamp(r.live_updated_at))})` : ''}</p>` : ''}
              ${r.live_gps_url ? `<p style="font-size:12px;margin:0 0 8px;word-break:break-all"><strong>GPS URL:</strong> <a href="${escapeHtml(r.live_gps_url)}" target="_blank" rel="noopener">${escapeHtml(r.live_gps_url)}</a></p>` : ''}
              <div class="field" style="margin-bottom:8px">
                <label>Operational Status</label>
                <select data-shuttle-status="${escapeHtml(r.id)}">
                  ${STATUS_OPTS.map((s) => `<option value="${s}" ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </div>
              <div class="btn-row">
                <button class="btn btn-primary btn-sm" data-save-shuttle="${escapeHtml(r.id)}">Save Status</button>
                <button class="btn btn-secondary btn-sm" data-edit-shuttle="${escapeHtml(r.id)}">Edit / Link GPS</button>
                <button class="btn ${isBroadcasting ? 'btn-danger' : 'btn-outline'} btn-sm" data-broadcast-shuttle="${escapeHtml(r.id)}">${isBroadcasting ? 'Stop Live GPS' : 'Share My GPS'}</button>
                <button class="btn btn-danger btn-sm" data-del-shuttle="${escapeHtml(r.id)}">Delete</button>
              </div>
            </article>`;
          }).join('')}
        </div>

        <section class="card" style="margin-top:20px">
          <h3>Ambulance Green Corridors (${ctx.data.green_corridors.length})</h3>
          <div style="display:grid;gap:8px;margin-bottom:12px">
            ${ctx.data.green_corridors.map((gc, idx) => `
              <div class="notice notice-ok" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <div><strong>From ${escapeHtml(gc.from)}</strong><br><small>${escapeHtml(gc.route)}</small></div>
                <button class="btn btn-danger btn-sm" data-del-gc="${idx}">Delete</button>
              </div>
            `).join('')}
          </div>
          <form id="addGcForm" class="form-grid">
            <div class="form-row-2">
              <div class="field"><label>Origin</label><input name="from" required placeholder="e.g. Near Beach Road"></div>
              <div class="field"><label>Route Path</label><input name="route" required placeholder="Street A → Street B → Hospital"></div>
            </div>
            <button class="btn btn-primary btn-sm" type="submit" style="justify-self:start">+ Add Green Corridor</button>
          </form>
        </section>
      `;
    }

    /* TAB: TRAFFIC PLAN & EMERGENCY (ALL FEEDS) */
    else if (activeTab === 'traffic_emg' && perms.traffic_emg) {
      const subNav = `
        <div class="admin-subtabs">
          ${[
            ['arrangements', `Arrangements (${ctx.data.new_year_info.length})`],
            ['diversions', `Diversions (${ctx.data.traffic_diversions.length})`],
            ['blocks', `Road Blocks (${ctx.data.road_blockings.length})`],
            ['gates', `Pass Gates (${ctx.data.pass_entry_points.length})`],
            ['passes', `Vehicle Passes (${ctx.data.vehicle_passes.length})`],
            ['churches', `Churches (${ctx.data.church_arrangements.length})`],
            ['pending', `Pending (${ctx.data.pending_confirmations.length})`],
            ['emergency', `Emergency # (${ctx.data.emergency_contacts.length})`],
          ].map(([k, lbl]) => `<button class="chip ${trafficSubTab === k ? 'active' : ''}" data-tsub="${k}">${lbl}</button>`).join('')}
        </div>
      `;
      let subBody = '';
      if (trafficSubTab === 'arrangements') {
        subBody = `
          <div style="display:grid;gap:8px;margin-bottom:12px">
            ${ctx.data.new_year_info.map((ny) => `
              <div class="notice" style="margin:0">
                <strong>${escapeHtml(ny.title)}</strong> <span class="badge badge-muted">${escapeHtml(ny.status || ny.verified_status || 'announced')}</span><br>
                <small>${escapeHtml(ny.zone || '')} · ${escapeHtml(ny.timing || '')}</small>
                <div class="btn-row" style="margin-top:6px">
                  <button class="btn btn-outline btn-sm" data-toggle-ny="${ny.id}">${ny.disabled ? 'Restore' : 'Disable'}</button>
                  <button class="btn btn-danger btn-sm" data-del-ny="${ny.id}">Delete</button>
                </div>
              </div>
            `).join('')}
          </div>
          <form id="addNyForm" class="card form-grid">
            <h3>Add New Year / Traffic Arrangement</h3>
            <div class="field"><label>Title</label><input name="title" required></div>
            <div class="form-row-2">
              <div class="field"><label>Zone / Location</label><input name="zone" required></div>
              <div class="field"><label>Timing</label><input name="timing" required></div>
            </div>
            <div class="field"><label>Details</label><textarea name="details" rows="2"></textarea></div>
            <div class="field"><label>Status</label><select name="status">${STATUS_OPTS.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></div>
            <button class="btn btn-primary btn-sm" type="submit" style="justify-self:start">+ Add Arrangement</button>
          </form>
        `;
      } else if (trafficSubTab === 'diversions') {
        subBody = `
          <div style="display:grid;gap:8px;margin-bottom:12px">
            ${ctx.data.traffic_diversions.map((d, idx) => `
              <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <div><strong>${idx + 1}. ${escapeHtml(d[0])}</strong><br><small>${escapeHtml(d[1])}</small></div>
                <button class="btn btn-danger btn-sm" data-del-div="${idx}">Del</button>
              </div>
            `).join('')}
          </div>
          <form id="addDivForm" class="card form-grid">
            <h3>Add Traffic Diversion</h3>
            <div class="field"><label>Junction</label><input name="junction" required></div>
            <div class="field"><label>Diversion Rule</label><textarea name="rule" rows="2" required></textarea></div>
            <button class="btn btn-primary btn-sm" type="submit" style="justify-self:start">+ Add Diversion</button>
          </form>
        `;
      } else if (trafficSubTab === 'blocks' || trafficSubTab === 'gates' || trafficSubTab === 'churches' || trafficSubTab === 'pending') {
        const keyMap = {
          blocks: { key: 'road_blockings', title: 'Road Blocking Point' },
          gates: { key: 'pass_entry_points', title: 'Pass-Holder Entry / Exit Gate' },
          churches: { key: 'church_arrangements', title: 'Church Arrangement' },
          pending: { key: 'pending_confirmations', title: 'Pending Police Confirmation' },
        };
        const cfg = keyMap[trafficSubTab];
        subBody = `
          <div style="display:grid;gap:6px;margin-bottom:12px">
            ${ctx.data[cfg.key].map((txt, idx) => `
              <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <span><strong>${idx + 1}.</strong> ${escapeHtml(txt)}</span>
                <button class="btn btn-danger btn-sm" data-del-strlist="${cfg.key}:${idx}">Delete</button>
              </div>
            `).join('')}
          </div>
          <form id="addStrListForm" data-target-key="${cfg.key}" class="admin-toolbar">
            <input name="text" type="search" required placeholder="Add new ${cfg.title}...">
            <button class="btn btn-primary btn-sm" type="submit">+ Add</button>
          </form>
        `;
      } else if (trafficSubTab === 'passes') {
        subBody = `
          <div class="card-grid" style="margin-bottom:12px">
            ${ctx.data.vehicle_passes.map((vp, idx) => `
              <div class="card" style="border-left:8px solid ${escapeHtml(vp.hex)}">
                <strong>${escapeHtml(vp.color)} Pass</strong>
                <p>${escapeHtml(vp.who)}</p>
                <button class="btn btn-danger btn-sm" data-del-pass="${idx}">Delete</button>
              </div>
            `).join('')}
          </div>
          <form id="addPassForm" class="card form-grid">
            <h3>Add Vehicle Pass Type</h3>
            <div class="form-row-2">
              <div class="field"><label>Pass Color Name</label><input name="color" required placeholder="e.g. Purple"></div>
              <div class="field"><label>Badge Color</label><input name="hex" type="color" value="#6D28D9"></div>
            </div>
            <div class="field"><label>Who Gets This Pass</label><input name="who" required></div>
            <button class="btn btn-primary btn-sm" type="submit" style="justify-self:start">+ Add Pass Type</button>
          </form>
        `;
      } else if (trafficSubTab === 'emergency') {
        subBody = `
          <div style="display:grid;gap:8px;margin-bottom:12px">
            ${ctx.data.emergency_contacts.map((c, idx) => `
              <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <div><strong>${escapeHtml(c.display || c.code)}</strong> — ${escapeHtml(c.name)}<br><small>${escapeHtml(c.desc)}</small></div>
                <button class="btn btn-danger btn-sm" data-del-emg="${idx}">Del</button>
              </div>
            `).join('')}
          </div>
          <form id="addEmgForm" class="card form-grid">
            <h3>Add Emergency Contact</h3>
            <div class="form-row-2">
              <div class="field"><label>Phone / Code</label><input name="code" required placeholder="e.g. 1077"></div>
              <div class="field"><label>Category</label><input name="category" value="all" placeholder="medical, women, traffic"></div>
            </div>
            <div class="field"><label>Service Name</label><input name="name" required></div>
            <div class="field"><label>Description</label><input name="desc" required></div>
            <button class="btn btn-primary btn-sm" type="submit" style="justify-self:start">+ Add Contact</button>
          </form>
        `;
      }
      body = subNav + subBody;
    }

    /* TAB: DO'S, DON'TS & SAFETY GUIDES */
    else if (activeTab === 'guides' && perms.guides) {
      const subNav = `
        <div class="admin-subtabs">
          <button class="chip ${guideSubTab === 'dos' ? 'active' : ''}" data-gsub="dos">Do's (${ctx.data.dos_list.length})</button>
          <button class="chip ${guideSubTab === 'donts' ? 'active' : ''}" data-gsub="donts">Don'ts (${ctx.data.donts_list.length})</button>
          <button class="chip ${guideSubTab === 'whatif' ? 'active' : ''}" data-gsub="whatif">What-If Guide (${ctx.data.what_if_guide.length})</button>
          <button class="chip ${guideSubTab === 'flags' ? 'active' : ''}" data-gsub="flags">Risk Flags (${ctx.data.flag_risks.length})</button>
        </div>
      `;
      let subBody = '';
      if (guideSubTab === 'dos' || guideSubTab === 'donts') {
        const key = guideSubTab === 'dos' ? 'dos_list' : 'donts_list';
        subBody = `
          <div style="display:grid;gap:6px;margin-bottom:12px">
            ${ctx.data[key].map((txt, idx) => `
              <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <span>${guideSubTab === 'dos' ? '✓' : '✕'} ${escapeHtml(txt)}</span>
                <button class="btn btn-danger btn-sm" data-del-strlist="${key}:${idx}">Delete</button>
              </div>
            `).join('')}
          </div>
          <form id="addStrListForm" data-target-key="${key}" class="admin-toolbar">
            <input name="text" type="search" required placeholder="Add new ${guideSubTab === 'dos' ? 'Do' : "Don't"} item...">
            <button class="btn btn-primary btn-sm" type="submit">+ Add</button>
          </form>
        `;
      } else if (guideSubTab === 'whatif') {
        subBody = `
          <div style="display:grid;gap:8px;margin-bottom:12px">
            ${ctx.data.what_if_guide.map((w, idx) => `
              <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <div><strong>${escapeHtml(w.case)}</strong> — ${escapeHtml(w.action)} ${w.num ? `(${escapeHtml(w.num)})` : ''}</div>
                <button class="btn btn-danger btn-sm" data-del-whatif="${idx}">Del</button>
              </div>
            `).join('')}
          </div>
          <form id="addWhatIfForm" class="card form-grid">
            <div class="field"><label>Situation ("What if...")</label><input name="case" required></div>
            <div class="field"><label>Action to Take</label><input name="action" required></div>
            <div class="field"><label>Helpline Number (optional)</label><input name="num" placeholder="e.g. 112"></div>
            <button class="btn btn-primary btn-sm" type="submit" style="justify-self:start">+ Add What-If Card</button>
          </form>
        `;
      } else {
        subBody = `
          <div style="display:grid;gap:8px;margin-bottom:12px">
            ${ctx.data.flag_risks.map((r, idx) => `
              <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px">
                <div><span class="flag-icon flag-${escapeHtml(r.flag)}"></span><strong>${escapeHtml(r.risk)}</strong> (${escapeHtml(r.when)}) — ${escapeHtml(r.action)}</div>
                <button class="btn btn-danger btn-sm" data-del-flag="${idx}">Del</button>
              </div>
            `).join('')}
          </div>
          <form id="addFlagForm" class="card form-grid">
            <div class="form-row-2">
              <div class="field"><label>Flag</label><select name="flag"><option value="red">Red</option><option value="yellow">Yellow</option><option value="green">Green</option></select></div>
              <div class="field"><label>Risk Topic</label><input name="risk" required></div>
            </div>
            <div class="field"><label>When It Rises</label><input name="when" required></div>
            <div class="field"><label>What To Do</label><input name="action" required></div>
            <button class="btn btn-primary btn-sm" type="submit" style="justify-self:start">+ Add Risk Flag</button>
          </form>
        `;
      }
      body = subNav + subBody;
    }

    /* TAB: PUBLISH, UPLOAD JSON & SYNC */
    else if (activeTab === 'publish' && perms.publish) {
      body = `
        <div class="card-grid-2">
          <section class="card">
            <h3>Immediate Publishing &amp; File Upload / Backup</h3>
            <p>All changes publish immediately to the live browser state and sync across open tabs. You can also upload a full <code>live.json</code> feed or download a backup for GitHub Pages deployment.</p>
            <div class="btn-row" style="margin-bottom:12px">
              <button class="btn btn-primary" id="pubLocalNowBtn">Publish All Live Now</button>
              <button class="btn btn-secondary" id="exportLiveJsonBtn">Download live.json</button>
              <button class="btn btn-outline" id="resetBaselineBtn">Reset Local Overrides</button>
            </div>
            <div class="admin-img-box">
              <label style="font-size:13px;font-weight:700;color:var(--navy)">Upload / Import JSON Feed (<code>live.json</code> or <code>bootstrap.json</code>)</label>
              <input type="file" id="importJsonFile" accept="application/json,.json">
              <small style="color:var(--muted)">Uploading merges valid feed arrays into the site and publishes live immediately.</small>
            </div>
            <p style="font-size:12px;color:var(--ink-soft);margin-top:10px">
              Last published: <strong>${escapeHtml(formatIstTimestamp(ctx.data._meta?.last_published_at))}</strong>
            </p>
          </section>
          <section class="card">
            <h3>Remote Static-Host Sync (GitHub / Feed URL)</h3>
            <form id="syncCfgForm" class="form-grid">
              <div class="field"><label>Public Live Feed URL (optional JSON)</label><input name="live_feed_url" value="${escapeHtml(syncCfg.live_feed_url || '')}" placeholder="https://raw.githubusercontent.com/.../data/live.json"></div>
              <div class="field"><label>GitHub Repo (owner/repo)</label><input name="github_repo" value="${escapeHtml(syncCfg.github_repo || '')}" placeholder="org/Puduvai_Raksha"></div>
              <div class="field"><label>Branch</label><input name="github_branch" value="${escapeHtml(syncCfg.github_branch || 'main')}"></div>
              <div class="field"><label>GitHub Personal Access Token (stored locally)</label><input name="github_token" type="password" value="${escapeHtml(syncCfg.github_token || '')}"></div>
              <div class="btn-row">
                <button class="btn btn-secondary btn-sm" type="submit">Save Sync Settings</button>
                <button class="btn btn-gold btn-sm" type="button" id="pushGithubBtn">Push Live to GitHub</button>
              </div>
            </form>
          </section>
        </div>
      `;
    }

    /* TAB: USERS & ACCESS */
    else if (activeTab === 'users' && perms.users) {
      body = `
        <div class="card-grid-2">
          <section class="card">
            <h3>Authorised Accounts (${users.length})</h3>
            <div style="display:grid;gap:10px">
              ${users.map((u) => `
                <div class="notice" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                  <div>
                    <strong>${escapeHtml(u.name)}</strong> (<code>${escapeHtml(u.username)}</code>)<br>
                    <small>${escapeHtml(ROLES[u.role]?.label || u.role)} · Status: <strong>${escapeHtml(u.status)}</strong></small>
                  </div>
                  <div class="btn-row">
                    ${u.role !== 'primary_admin' ? `
                      <button class="btn btn-outline btn-sm" data-u-status="${escapeHtml(u.username)}:active">Grant</button>
                      <button class="btn btn-outline btn-sm" data-u-status="${escapeHtml(u.username)}:restricted">Restrict</button>
                      <button class="btn btn-danger btn-sm" data-u-status="${escapeHtml(u.username)}:revoked">Revoke</button>
                      <button class="btn btn-secondary btn-sm" data-u-pass="${escapeHtml(u.username)}">Reset Passcode</button>
                    ` : '<span class="badge badge-ok">Primary</span><small>Passcode is set in Cloudflare</small>'}
                  </div>
                </div>
              `).join('')}
            </div>
          </section>
          <section class="card">
            <h3>Invite Additional Operator</h3>
            <form id="inviteUserForm" class="form-grid">
              <div class="field"><label>Username</label><input name="username" required placeholder="e.g. police_desk2"></div>
              <div class="field"><label>Full Name / Desk</label><input name="name" required placeholder="e.g. Beach Road Desk"></div>
              <div class="field"><label>Role</label>
                <select name="role">
                  <option value="traffic_ops">Traffic &amp; Parking Officer</option>
                  <option value="facility_ops">Facilities &amp; Safety Officer</option>
                  <option value="viewer_restricted">Restricted Operator (Read-Only)</option>
                </select>
              </div>
              <div class="field"><label>Temporary Passcode</label><input name="password" type="password" required minlength="10"></div>
              <button class="btn btn-primary" type="submit">Invite &amp; Grant Access</button>
            </form>
          </section>
        </div>
      `;
    }

    /* TAB: AUDIT HISTORY */
    else if (activeTab === 'audit') {
      body = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Time (IST)</th><th>Operator</th><th>Section</th><th>Record</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>
              ${audit.length ? audit.map((a) => `
                <tr>
                  <td><small>${escapeHtml(formatIstTimestamp(a.timestamp))}</small></td>
                  <td><strong>${escapeHtml(a.actor)}</strong><br><small>${escapeHtml(a.role)}</small></td>
                  <td>${escapeHtml(a.section)}</td>
                  <td>${escapeHtml(a.itemName)}</td>
                  <td><span class="badge badge-teal">${escapeHtml(a.action)}</span></td>
                  <td><small>${escapeHtml(a.details)}</small></td>
                </tr>
              `).join('') : '<tr><td colspan="6">No activity recorded yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <div class="eyebrow">SIGNED IN: ${escapeHtml(session.name)} (${escapeHtml(ROLES[session.role]?.label || session.role)})</div>
            <h1>Operations Control Center</h1>
            <p>Full live control: parking locations &amp; slot meters, lactation rooms, facilities, map places, banners, shuttles, traffic plans, safety guides, photo/JSON uploads &amp; deletions.</p>
          </div>
          <div class="btn-row">
            <a class="btn btn-secondary btn-sm" href="#/facilities">View Facilities &amp; Slots</a>
            <a class="btn btn-outline btn-sm" href="#/">Public Site</a>
            <button class="btn btn-danger btn-sm" id="admLogoutBtn">Sign Out</button>
          </div>
        </div>

        <div class="tabs">
          ${perms.parking ? `<button class="tab-btn ${activeTab === 'parking' ? 'active' : ''}" data-atab="parking">Parking &amp; Slots (${db.parking.length})</button>` : ''}
          ${perms.missing ? `<button class="tab-btn ${activeTab === 'missing' ? 'active' : ''}" data-atab="missing">Missing Persons (${db.missing.length})</button>` : ''}
          ${perms.facilities ? `<button class="tab-btn ${activeTab === 'facilities' ? 'active' : ''}" data-atab="facilities">Facilities &amp; Lactation (${ctx.data.facilities.length})</button>` : ''}
          ${perms.places ? `<button class="tab-btn ${activeTab === 'places' ? 'active' : ''}" data-atab="places">Locations (${ctx.data.places.length})</button>` : ''}
          ${perms.announcements ? `<button class="tab-btn ${activeTab === 'announcements' ? 'active' : ''}" data-atab="announcements">Banners (${ctx.data.announcements.length})</button>` : ''}
          ${perms.shuttles ? `<button class="tab-btn ${activeTab === 'shuttles' ? 'active' : ''}" data-atab="shuttles">Shuttles (${ctx.data.shuttle_routes.length})</button>` : ''}
          ${perms.traffic_emg ? `<button class="tab-btn ${activeTab === 'traffic_emg' ? 'active' : ''}" data-atab="traffic_emg">Traffic &amp; Emergency</button>` : ''}
          ${perms.guides ? `<button class="tab-btn ${activeTab === 'guides' ? 'active' : ''}" data-atab="guides">Do's &amp; Guides</button>` : ''}
          ${perms.publish ? `<button class="tab-btn ${activeTab === 'publish' ? 'active' : ''}" data-atab="publish">Upload &amp; Publish</button>` : ''}
          ${perms.users ? `<button class="tab-btn ${activeTab === 'users' ? 'active' : ''}" data-atab="users">Users &amp; Access</button>` : ''}
          <button class="tab-btn ${activeTab === 'audit' ? 'active' : ''}" data-atab="audit">History (${audit.length})</button>
        </div>
        ${body}
      </div>
    `;

    /* --- Bind Global Controls --- */
    container.querySelector('#admLogoutBtn').addEventListener('click', async () => {
      try {
        await logout();
      } catch (err) {
        ctx.toast(`Not signed out: ${err.message}`, 'warn');
        return;
      }
      session = null;
      ctx.toast('Signed out.', 'info');
      draw();
    });
    container.querySelectorAll('[data-atab]').forEach((b) =>
      b.addEventListener('click', async () => {
        activeTab = b.dataset.atab;
        if (['parking', 'missing', 'audit'].includes(activeTab)) await loadDatabase();
        draw();
      })
    );
    container.querySelectorAll('[data-tsub]').forEach((b) =>
      b.addEventListener('click', () => { trafficSubTab = b.dataset.tsub; draw(); })
    );
    container.querySelectorAll('[data-gsub]').forEach((b) =>
      b.addEventListener('click', () => { guideSubTab = b.dataset.gsub; draw(); })
    );

    /* --- Missing persons --- */
    container.querySelector('#addMissingBtn')?.addEventListener('click', () => openMissingEditor());
    container.querySelectorAll('[data-edit-mp]').forEach((b) =>
      b.addEventListener('click', () => openMissingEditor(db.missing.find((p) => p.id === b.dataset.editMp))));
    container.querySelectorAll('[data-found-mp],[data-del-mp]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.foundMp || b.dataset.delMp;
        if (!confirm('Remove this alert from the website and delete its details and photo?')) return;
        saveToDatabase('missing person alert removed', () => apiRequest(`/api/admin/missing/${id}?reason=${b.dataset.foundMp ? 'found' : 'removed'}`, { method: 'DELETE' }));
      }));

    /* --- Parking & Slot Meter Controls --- */
    container.querySelector('#addParkingBtn')?.addEventListener('click', () => openParkingEditor(null));
    container.querySelector('#reloadParkingBtn')?.addEventListener('click', async () => { await loadDatabase(); draw(); });
    container.querySelector('#resetAllSlotsOpenBtn')?.addEventListener('click', () => {
      if (!confirm('Reset all parking lots to 100% available (open)?')) return;
      saveToDatabase('All lots marked open (100% free)', async () => {
        const failed = [];
        for (const pk of db.parking) {
          const changes = { ...pk, availability_status: 'open', ...(pk.total_slots > 0 ? { available_slots: pk.total_slots } : {}) };
          clearVehicleSpace(changes);
          try { await putLot(pk, changes); } catch (err) { failed.push(`P${pk.lot_no} (${err.message})`); }
        }
        if (failed.length) throw new Error(`${db.parking.length - failed.length} of ${db.parking.length} lots were updated. Not updated: ${failed.join('; ')}`);
      });
    });
    /* Quick controls: work out the new values, save them, then redraw from the database. */
    const quickUpdate = (id, work) => {
      const pk = db.parking.find((x) => String(x.id) === id);
      if (!pk) return;
      const total = Math.max(0, Number(pk.total_slots) || 0) || 100;
      const next = { ...pk, total_slots: total };
      clearVehicleSpace(next); // an overall change replaces the separate numbers
      const label = work(next, total);
      saveToDatabase(`${pk.name}, ${label}`, () => putLot(pk, next));
    };
    /* Cars, bikes and buses separately: saves the numbers of every row of the lot. */
    const saveSplit = (id, changeKey = '', change = 0) => quickUpdate(id, (next) => {
      const pcts = {};
      const names = vehicleTypes(next).map((t) => {
        const typed = Math.round(Number(container.querySelector(`[data-split-inp="${id}:${t.key}"]`).value) || 0);
        pcts[t.key] = Math.max(0, Math.min(100, typed + (t.key === changeKey ? change : 0)));
        return `${t.label} ${pcts[t.key]}%`;
      });
      setVehicleSpace(next, pcts);
      next.availability_status = syncStatusFromSlots({ ...next, availability_status: 'open' });
      return `${names.join(', ')} free`;
    });
    container.querySelectorAll('[data-split-save]').forEach((b) => b.addEventListener('click', () => saveSplit(b.dataset.splitSave)));
    container.querySelectorAll('[data-split-delta]').forEach((b) =>
      b.addEventListener('click', () => {
        const [id, key, change] = b.dataset.splitDelta.split(':');
        saveSplit(id, key, Number(change));
      })
    );
    container.querySelectorAll('[data-slot-delta]').forEach((b) =>
      b.addEventListener('click', () => {
        const [id, deltaStr] = b.dataset.slotDelta.split(':');
        quickUpdate(id, (next, total) => {
          const nextPct = Math.max(0, Math.min(100, getParkingSlotStats(next).pctAvailable + Number(deltaStr)));
          next.available_slots = Math.round((nextPct / 100) * total);
          next.availability_status = syncStatusFromSlots({ ...next, availability_status: 'open' });
          return `${nextPct}% space free`;
        });
      })
    );
    container.querySelectorAll('[data-slot-save]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.slotSave;
        quickUpdate(id, (next, total) => {
          const pct = Math.max(0, Math.min(100, Math.round(Number(container.querySelector(`[data-slot-pct-inp="${id}"]`).value) || 0)));
          next.available_slots = Math.round((pct / 100) * total);
          next.availability_status = syncStatusFromSlots({ ...next, availability_status: 'open' });
          return `${pct}% space free`;
        });
      })
    );
    container.querySelectorAll('[data-slot-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        const [id, preset] = b.dataset.slotPreset.split(':');
        quickUpdate(id, (next, total) => {
          next.available_slots = preset === 'open' ? total : 0;
          next.availability_status = preset;
          return `${preset.toUpperCase()} (${preset === 'open' ? 100 : 0}% free)`;
        });
      })
    );
    container.querySelectorAll('[data-edit-pk]').forEach((b) =>
      b.addEventListener('click', () => openParkingEditor(db.parking.find((x) => String(x.id) === b.dataset.editPk)))
    );
    container.querySelectorAll('[data-qr-pk]').forEach((b) =>
      b.addEventListener('click', () => {
        const pk = db.parking.find((x) => String(x.id) === b.dataset.qrPk);
        if (!pk) return;
        const url = qrUrl(pk);
        ctx.openModal(`QR VERIFICATION · P${pk.lot_no}`, pk.name, `
          <div style="text-align:center">
            <div class="qr-svg-wrap">${renderQRSvg(url, { fg: '#0D2C4D' })}</div>
            <p style="font-size:12px;word-break:break-all"><strong>Destination:</strong> <a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(url)}</a></p>
            <p style="font-size:12px"><strong>Walking:</strong> <a href="${escapeHtml(directionsUrl(pk, 'walking'))}" target="_blank" rel="noopener">Open Walking Route</a></p>
          </div>
        `);
      })
    );
    container.querySelectorAll('[data-toggle-pk]').forEach((b) =>
      b.addEventListener('click', () => {
        const pk = db.parking.find((x) => String(x.id) === b.dataset.togglePk);
        if (!pk) return;
        const disabled = !pk.disabled;
        saveToDatabase(`${pk.name}, ${disabled ? 'disabled' : 'restored'}`, () => putLot(pk, { disabled, status: disabled ? 'disabled' : 'confirmed_operational' }));
      })
    );
    container.querySelectorAll('[data-del-pk]').forEach((b) =>
      b.addEventListener('click', () => {
        const pk = db.parking.find((x) => String(x.id) === b.dataset.delPk);
        if (!pk) return;
        if (!confirm(`Delete parking lot "${pk.name}"?`)) return;
        saveToDatabase(`${pk.name}, deleted`, () => apiRequest(`/api/admin/parking/${encodeURIComponent(pk.id)}?version=${pk.version}`, { method: 'DELETE' }));
      })
    );
    container.querySelector('#add2wForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = String(new FormData(e.target).get('street')).trim();
      if (!val) return;
      saveToDatabase(`${val}, two-wheeler street added`, () => putStreets([...db.streets, val]));
    });
    container.querySelectorAll('[data-del-2w]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.del2w);
        saveToDatabase(`${db.streets[idx]}, two-wheeler street removed`, () => putStreets(db.streets.filter((_, i) => i !== idx)));
      })
    );

    /* --- Facilities & Lactation Handlers --- */
    container.querySelector('#addFacBtn')?.addEventListener('click', () => openFacilityEditor(null, 'hospital'));
    container.querySelector('#addLactBtn')?.addEventListener('click', () => openFacilityEditor(null, 'lactation'));
    container.querySelector('#addOtherFacBtn')?.addEventListener('click', () => openFacilityEditor(null, 'other'));
    container.querySelector('#admFacSearch')?.addEventListener('input', (e) => {
      facSearch = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const inp = container.querySelector('#admFacSearch');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    });
    container.querySelector('#admFacTypeFilter')?.addEventListener('change', (e) => {
      facTypeFilter = e.target.value;
      draw();
    });
    container.querySelectorAll('[data-edit-fac]').forEach((b) =>
      b.addEventListener('click', () => openFacilityEditor(ctx.data.facilities.find((x) => String(x.id) === b.dataset.editFac)))
    );
    container.querySelectorAll('[data-toggle-fac]').forEach((b) =>
      b.addEventListener('click', () => {
        const f = ctx.data.facilities.find((x) => String(x.id) === b.dataset.toggleFac);
        if (!f) return;
        f.disabled = !f.disabled;
        f.status = f.disabled ? 'disabled' : 'confirmed_operational';
        saveAndPublish('facilities', f.name, f.disabled ? 'disable' : 'restore', f.type);
        draw();
      })
    );
    container.querySelectorAll('[data-expire-fac]').forEach((b) =>
      b.addEventListener('click', () => {
        const f = ctx.data.facilities.find((x) => String(x.id) === b.dataset.expireFac);
        if (!f) return;
        f.expires_at = new Date(Date.now() - 60000).toISOString();
        f.status = 'closed';
        saveAndPublish('facilities', f.name, 'expire', 'Marked expired');
        draw();
      })
    );
    container.querySelectorAll('[data-del-fac]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = ctx.data.facilities.findIndex((x) => String(x.id) === b.dataset.delFac);
        if (idx === -1) return;
        if (!confirm(`Delete facility "${ctx.data.facilities[idx].name}"?`)) return;
        const [removed] = ctx.data.facilities.splice(idx, 1);
        saveAndPublish('facilities', removed.name, 'delete', removed.type);
        draw();
      })
    );

    /* --- Places & Locations Handlers --- */
    container.querySelector('#addPlaceBtn')?.addEventListener('click', () => openPlaceEditor(null));
    container.querySelector('#admPlaceSearch')?.addEventListener('input', (e) => {
      placeSearch = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const inp = container.querySelector('#admPlaceSearch');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    });
    container.querySelector('#admPlaceCatFilter')?.addEventListener('change', (e) => {
      placeCatFilter = e.target.value;
      draw();
    });
    container.querySelectorAll('[data-edit-place]').forEach((b) =>
      b.addEventListener('click', () => openPlaceEditor(ctx.data.places.find((x) => String(x.id) === b.dataset.editPlace)))
    );
    container.querySelectorAll('[data-toggle-place]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = ctx.data.places.find((x) => String(x.id) === b.dataset.togglePlace);
        if (!p) return;
        p.disabled = !p.disabled;
        p.status = p.disabled ? 'disabled' : 'confirmed_operational';
        p.verified_status = p.status;
        saveAndPublish('places', p.name, p.disabled ? 'disable' : 'restore', p.category);
        draw();
      })
    );
    container.querySelectorAll('[data-del-place]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = ctx.data.places.findIndex((x) => String(x.id) === b.dataset.delPlace);
        if (idx === -1) return;
        if (!confirm(`Delete location "${ctx.data.places[idx].name}"?`)) return;
        const [removed] = ctx.data.places.splice(idx, 1);
        saveAndPublish('places', removed.name, 'delete', removed.category);
        draw();
      })
    );

    /* --- Announcement Handlers --- */
    container.querySelector('#addAnnBtn')?.addEventListener('click', () => openAnnouncementEditor(null));
    container.querySelectorAll('[data-edit-ann]').forEach((b) =>
      b.addEventListener('click', () => openAnnouncementEditor(ctx.data.announcements.find((x) => String(x.id) === b.dataset.editAnn)))
    );
    container.querySelectorAll('[data-toggle-ann]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = ctx.data.announcements.find((x) => String(x.id) === b.dataset.toggleAnn);
        if (!a) return;
        a.disabled = !a.disabled;
        a.status = a.disabled ? 'disabled' : 'confirmed_operational';
        saveAndPublish('announcements', a.title?.en || String(a.id), a.disabled ? 'disable' : 'restore', '');
        draw();
      })
    );
    container.querySelectorAll('[data-del-ann]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = ctx.data.announcements.findIndex((x) => String(x.id) === b.dataset.delAnn);
        if (idx === -1) return;
        const [removed] = ctx.data.announcements.splice(idx, 1);
        saveAndPublish('announcements', removed.title?.en || String(removed.id), 'delete', '');
        draw();
      })
    );

    /* --- Shuttle & Green Corridor Handlers --- */
    container.querySelector('#addShuttleBtn')?.addEventListener('click', () => openShuttleEditor(null));
    container.querySelectorAll('[data-edit-shuttle]').forEach((b) =>
      b.addEventListener('click', () => openShuttleEditor(ctx.data.shuttle_routes.find((x) => x.id === b.dataset.editShuttle)))
    );
    container.querySelectorAll('[data-broadcast-shuttle]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.broadcastShuttle;
        const rt = ctx.data.shuttle_routes.find((x) => x.id === id);
        if (!rt) return;
        if (window.__prShuttleWatchId !== undefined && window.__prShuttleWatchRoute === id) {
          navigator.geolocation.clearWatch(window.__prShuttleWatchId);
          window.__prShuttleWatchId = undefined;
          window.__prShuttleWatchRoute = undefined;
          ctx.toast(`Stopped live GPS broadcast for ${rt.name}`, 'info');
          draw();
          return;
        }
        if (!navigator.geolocation) return ctx.toast('GPS not supported on this device.', 'warn');
        if (window.__prShuttleWatchId !== undefined) {
          navigator.geolocation.clearWatch(window.__prShuttleWatchId);
        }
        window.__prShuttleWatchRoute = id;
        window.__prShuttleWatchId = navigator.geolocation.watchPosition(
          (pos) => {
            rt.live_lat = Number(pos.coords.latitude.toFixed(6));
            rt.live_lon = Number(pos.coords.longitude.toFixed(6));
            rt.live_updated_at = new Date().toISOString();
            publishLocalLiveState(ctx.data, session.username);
            ctx.toast(`Live GPS updated for ${rt.name}`, 'ok');
          },
          () => {
            window.__prShuttleWatchId = undefined;
            window.__prShuttleWatchRoute = undefined;
            ctx.toast('Location permission denied — could not share GPS.', 'warn');
            draw();
          },
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
        );
        ctx.toast(`Started live GPS sharing for ${rt.name}`, 'ok');
        draw();
      })
    );
    container.querySelectorAll('[data-save-shuttle]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.saveShuttle;
        const rt = ctx.data.shuttle_routes.find((x) => x.id === id);
        if (!rt) return;
        rt.status = container.querySelector(`[data-shuttle-status="${id}"]`).value;
        rt.last_verified = new Date().toISOString().slice(0, 10);
        saveAndPublish('shuttles', rt.name, 'status', rt.status);
        draw();
      })
    );
    container.querySelectorAll('[data-del-shuttle]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = ctx.data.shuttle_routes.findIndex((x) => x.id === b.dataset.delShuttle);
        if (idx === -1) return;
        if (!confirm(`Delete shuttle route "${ctx.data.shuttle_routes[idx].name}"?`)) return;
        const [rem] = ctx.data.shuttle_routes.splice(idx, 1);
        saveAndPublish('shuttles', rem.name, 'delete', '');
        draw();
      })
    );
    container.querySelector('#addGcForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const gc = { from: String(fd.get('from')).trim(), route: String(fd.get('route')).trim() };
      ctx.data.green_corridors.push(gc);
      saveAndPublish('shuttles', gc.from, 'add_corridor', gc.route);
      draw();
    });
    container.querySelectorAll('[data-del-gc]').forEach((b) =>
      b.addEventListener('click', () => {
        const [rem] = ctx.data.green_corridors.splice(Number(b.dataset.delGc), 1);
        if (rem) saveAndPublish('shuttles', rem.from, 'delete_corridor', '');
        draw();
      })
    );

    /* --- Traffic, Emergency & Guides Handlers --- */
    container.querySelector('#addNyForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const item = {
        id: Date.now(),
        kind: 'advisory',
        title: String(fd.get('title')).trim(),
        zone: String(fd.get('zone')).trim(),
        timing: String(fd.get('timing')).trim(),
        details: String(fd.get('details')).trim(),
        status: String(fd.get('status')),
        verified_status: String(fd.get('status')),
      };
      ctx.data.new_year_info.unshift(item);
      saveAndPublish('newyear', item.title, 'add', item.status);
      draw();
    });
    container.querySelectorAll('[data-toggle-ny]').forEach((b) =>
      b.addEventListener('click', () => {
        const ny = ctx.data.new_year_info.find((x) => String(x.id) === b.dataset.toggleNy);
        if (!ny) return;
        ny.disabled = !ny.disabled;
        ny.status = ny.disabled ? 'disabled' : 'confirmed_operational';
        saveAndPublish('newyear', ny.title, ny.disabled ? 'disable' : 'restore', '');
        draw();
      })
    );
    container.querySelectorAll('[data-del-ny]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = ctx.data.new_year_info.findIndex((x) => String(x.id) === b.dataset.delNy);
        if (idx === -1) return;
        const [rem] = ctx.data.new_year_info.splice(idx, 1);
        saveAndPublish('newyear', rem.title, 'delete', '');
        draw();
      })
    );
    container.querySelector('#addDivForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const entry = [String(fd.get('junction')).trim(), String(fd.get('rule')).trim()];
      ctx.data.traffic_diversions.push(entry);
      saveAndPublish('newyear', entry[0], 'add_diversion', entry[1]);
      draw();
    });
    container.querySelectorAll('[data-del-div]').forEach((b) =>
      b.addEventListener('click', () => {
        const [rem] = ctx.data.traffic_diversions.splice(Number(b.dataset.delDiv), 1);
        if (rem) saveAndPublish('newyear', rem[0], 'delete_diversion', '');
        draw();
      })
    );
    container.querySelector('#addStrListForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const key = e.target.dataset.targetKey;
      const val = String(new FormData(e.target).get('text')).trim();
      if (!val || !Array.isArray(ctx.data[key])) return;
      ctx.data[key].push(val);
      saveAndPublish(key, val.slice(0, 40), 'add', key);
      draw();
    });
    container.querySelectorAll('[data-del-strlist]').forEach((b) =>
      b.addEventListener('click', () => {
        const [key, idxStr] = b.dataset.delStrlist.split(':');
        if (!Array.isArray(ctx.data[key])) return;
        const [rem] = ctx.data[key].splice(Number(idxStr), 1);
        if (rem) saveAndPublish(key, String(rem).slice(0, 40), 'delete', key);
        draw();
      })
    );
    container.querySelector('#addPassForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const p = { color: String(fd.get('color')).trim(), hex: String(fd.get('hex')), who: String(fd.get('who')).trim() };
      ctx.data.vehicle_passes.push(p);
      saveAndPublish('newyear', p.color, 'add_pass', p.who);
      draw();
    });
    container.querySelectorAll('[data-del-pass]').forEach((b) =>
      b.addEventListener('click', () => {
        const [rem] = ctx.data.vehicle_passes.splice(Number(b.dataset.delPass), 1);
        if (rem) saveAndPublish('newyear', rem.color, 'delete_pass', '');
        draw();
      })
    );
    container.querySelector('#addEmgForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const c = {
        code: String(fd.get('code')).trim(),
        name: String(fd.get('name')).trim(),
        desc: String(fd.get('desc')).trim(),
        category: String(fd.get('category')).trim() || 'all',
      };
      ctx.data.emergency_contacts.push(c);
      saveAndPublish('emergency', c.name, 'add', c.code);
      draw();
    });
    container.querySelectorAll('[data-del-emg]').forEach((b) =>
      b.addEventListener('click', () => {
        const [rem] = ctx.data.emergency_contacts.splice(Number(b.dataset.delEmg), 1);
        if (rem) saveAndPublish('emergency', rem.name, 'delete', rem.code);
        draw();
      })
    );
    container.querySelector('#addWhatIfForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const w = { case: String(fd.get('case')).trim(), action: String(fd.get('action')).trim(), num: String(fd.get('num')).trim() };
      ctx.data.what_if_guide.push(w);
      saveAndPublish('guides', w.case, 'add_whatif', w.num);
      draw();
    });
    container.querySelectorAll('[data-del-whatif]').forEach((b) =>
      b.addEventListener('click', () => {
        const [rem] = ctx.data.what_if_guide.splice(Number(b.dataset.delWhatif), 1);
        if (rem) saveAndPublish('guides', rem.case, 'delete_whatif', '');
        draw();
      })
    );
    container.querySelector('#addFlagForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const r = { flag: String(fd.get('flag')), risk: String(fd.get('risk')).trim(), when: String(fd.get('when')).trim(), action: String(fd.get('action')).trim() };
      ctx.data.flag_risks.push(r);
      saveAndPublish('guides', r.risk, 'add_flag', r.flag);
      draw();
    });
    container.querySelectorAll('[data-del-flag]').forEach((b) =>
      b.addEventListener('click', () => {
        const [rem] = ctx.data.flag_risks.splice(Number(b.dataset.delFlag), 1);
        if (rem) saveAndPublish('guides', rem.risk, 'delete_flag', '');
        draw();
      })
    );

    /* --- Publish, Import JSON & Sync Handlers --- */
    container.querySelector('#pubLocalNowBtn')?.addEventListener('click', () => {
      saveAndPublish('system', 'All Datasets', 'publish_live', 'Manual full publish');
      draw();
    });
    container.querySelector('#importJsonFile')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON feed.');
        const feedKeys = [
          // Parking is not imported: an old backup would replace the live counts in the database.
          'facilities', 'announcements', 'shuttle_routes', 'new_year_info',
          'traffic_diversions', 'road_blockings', 'pass_entry_points', 'emergency_contacts',
          'places', 'green_corridors', 'vehicle_passes',
          'church_arrangements', 'pending_confirmations', 'dos_list', 'donts_list',
          'flag_risks', 'what_if_guide',
        ];
        let count = 0;
        feedKeys.forEach((k) => {
          if (Array.isArray(parsed[k])) {
            ctx.data[k] = parsed[k];
            count++;
          }
        });
        if (!count) throw new Error('No recognized feed arrays found in this JSON file.');
        saveAndPublish('system', f.name, 'import_json', `Imported ${count} feed sections`);
        draw();
      } catch (err) {
        ctx.toast(`Import failed: ${err.message}`, 'warn');
      }
    });
    container.querySelector('#exportLiveJsonBtn')?.addEventListener('click', () => {
      const payload = publishLocalLiveState(ctx.data, session.username);
      if (hasPermission(session, 'parking')) Object.assign(payload, { parking: db.parking, two_wheeler_streets: db.streets });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'live.json';
      a.click();
      URL.revokeObjectURL(a.href);
      ctx.toast('Downloaded live.json', 'ok');
    });
    container.querySelector('#resetBaselineBtn')?.addEventListener('click', async () => {
      if (!confirm('Clear all local changes and revert to bundled baseline data?')) return;
      clearLocalLiveState();
      recordAudit(session.username, session.role, 'system', 'Baseline', 'reset', 'Cleared local live overrides');
      await ctx.refreshData();
      ctx.toast('Reset to bundled baseline.', 'info');
      draw();
    });
    container.querySelector('#syncCfgForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      saveSyncConfig({
        live_feed_url: String(fd.get('live_feed_url')).trim(),
        github_repo: String(fd.get('github_repo')).trim(),
        github_branch: String(fd.get('github_branch')).trim() || 'main',
        github_token: String(fd.get('github_token')).trim(),
      });
      ctx.toast('Sync settings saved.', 'ok');
    });
    container.querySelector('#pushGithubBtn')?.addEventListener('click', async () => {
      try {
        const payload = publishLocalLiveState(ctx.data, session.username);
        await publishToRemoteGitHub(payload);
        recordAudit(session.username, session.role, 'system', 'data/live.json', 'remote_publish', 'Pushed to GitHub');
        ctx.toast('Published live to GitHub repository!', 'ok');
      } catch (err) {
        ctx.toast(err.message, 'warn');
      }
    });

    /* --- User Management Handlers --- */
    container.querySelector('#inviteUserForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await inviteUser({
          username: fd.get('username'),
          name: fd.get('name'),
          role: fd.get('role'),
          password: fd.get('password'),
        });
        ctx.toast('User invited and granted access.', 'ok');
        draw();
      } catch (err) {
        ctx.toast(err.message, 'warn');
      }
    });
    container.querySelectorAll('[data-u-status]').forEach((b) =>
      b.addEventListener('click', async () => {
        const [uname, st] = b.dataset.uStatus.split(':');
        try {
          await updateUserAccess(uname, { status: st });
          ctx.toast(`Updated ${uname} → ${st}`, 'ok');
          draw();
        } catch (err) {
          ctx.toast(err.message, 'warn');
        }
      })
    );
    container.querySelectorAll('[data-u-pass]').forEach((b) =>
      b.addEventListener('click', async () => {
        const uname = b.dataset.uPass;
        const np = prompt(`Enter new passcode for ${uname} (min 10 chars):`);
        if (!np) return;
        try {
          await updateUserAccess(uname, { password: np });
          ctx.toast(`Passcode updated for ${uname}`, 'ok');
        } catch (err) {
          ctx.toast(err.message, 'warn');
        }
      })
    );
  }

  await loadDatabase();
  await draw();
}
