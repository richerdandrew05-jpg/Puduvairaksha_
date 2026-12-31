/* Puduvai Raksha — Live Data Store, Offline Sync & Immediate Publishing
 * Supports:
 * 0. Parking: always from the API (Cloudflare D1), see "Live parking" below
 * 1. Bundled baseline (./data/bootstrap.json)
 * 2. Optional live JSON feed (./data/live.json or admin-configured HTTPS endpoint)
 * 3. Instant browser-published live state (localStorage + BroadcastChannel)
 * 4. Optional 1-click remote publish to GitHub Contents API (data/live.json)
 */

import { updateTimeHtml } from './update-time.js';
import { vehicleSpaceHtml } from './vehicle-slots.js';
import { apiAsset, apiRequest } from './api.js';

const LIVE_KEY = 'pr_live_state_v1';
const CACHE_META_KEY = 'pr_cache_meta_v1';
const SYNC_CFG_KEY = 'pr_sync_config_v1';
const CHANNEL_NAME = 'puduvai-raksha-live';

let bc = null;
try { bc = new BroadcastChannel(CHANNEL_NAME); } catch { bc = null; }

export function getSyncConfig() {
  try { return JSON.parse(localStorage.getItem(SYNC_CFG_KEY) || '{}'); } catch { return {}; }
}

export function saveSyncConfig(cfg) {
  localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(cfg || {}));
}

export function getLocalLiveState() {
  try { return JSON.parse(localStorage.getItem(LIVE_KEY) || 'null'); } catch { return null; }
}

export function getCacheMeta() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_META_KEY) || 'null') || {
      last_synced_at: null,
      last_published_at: null,
      source: 'bundled_baseline',
    };
  } catch {
    return { last_synced_at: null, last_published_at: null, source: 'bundled_baseline' };
  }
}

function saveCacheMeta(meta) {
  try { localStorage.setItem(CACHE_META_KEY, JSON.stringify(meta)); } catch { /* ignore */ }
}

export function isItemExpired(item) {
  if (!item || !item.expires_at) return false;
  const ts = Date.parse(item.expires_at);
  return !Number.isNaN(ts) && ts < Date.now();
}

export function isItemPublicVisible(item) {
  if (!item) return false;
  if (item.disabled || item.status === 'disabled' || item.status === 'deleted') return false;
  if (isItemExpired(item)) return false;
  return true;
}

export function isCacheStale() {
  const meta = getCacheMeta();
  const ref = meta.last_published_at || meta.last_synced_at;
  if (!ref) return !navigator.onLine;
  const ageMs = Date.now() - Date.parse(ref);
  if (Number.isNaN(ageMs)) return false;
  const now = new Date();
  const isEventWindow = (now.getMonth() === 11 && now.getDate() >= 31) || (now.getMonth() === 0 && now.getDate() <= 2);
  const maxAgeMs = isEventWindow ? 2 * 3600 * 1000 : 24 * 3600 * 1000;
  return ageMs > maxAgeMs;
}

export function formatIstTimestamp(iso) {
  if (!iso) return 'Not yet synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }) + ' IST';
}

export function statusBadgeMeta(status) {
  switch (status) {
    case 'confirmed_operational': return { cls: 'badge-ok', label: 'Confirmed Operational' };
    case 'announced': return { cls: 'badge-teal', label: 'Officially Announced' };
    case 'awaiting_confirmation': return { cls: 'badge-warn', label: 'Awaiting Confirmation' };
    case 'closed': return { cls: 'badge-navy', label: 'Closed' };
    case 'cancelled': return { cls: 'badge-danger', label: 'Cancelled' };
    case 'disabled': return { cls: 'badge-muted', label: 'Unavailable' };
    case 'pending_police_approval': return { cls: 'badge-warn', label: 'Awaiting Confirmation' };
    default: return { cls: 'badge-muted', label: 'Reference — Verify Locally' };
  }
}

/* ---- Live parking ----
 * D1, read through the API, is the only source of live parking data. The copy kept on the device is
 * shown only when the API cannot be reached, and is always labelled with its time. The lots bundled with
 * the site give names and locations only: their space counts were never live, so they are not shown. */
const LAST_KNOWN_KEY = 'pr_parking_last_known_v1';
const OUTDATED_AFTER_MS = 90 * 1000;
let liveParking = null;
let parkingRequest = null;
let bundledParking = {};

function withPhotoAddresses(pk) {
  return { ...pk, photo_url: apiAsset(pk.photo_url), map_url: apiAsset(pk.map_url) };
}

async function requestParking() {
  const res = await apiRequest('/api/parking');
  if (!Array.isArray(res.parking)) throw new Error('Unexpected parking data.');
  liveParking = {
    parking: res.parking.map(withPhotoAddresses),
    two_wheeler_streets: res.two_wheeler_streets || [],
    missing_persons: res.missing_persons || [],
    updated_at: res.updated_at,
    fetched_at: new Date().toISOString(),
  };
  // Details of a missing person are never kept on a visitor's device.
  try { localStorage.setItem(LAST_KNOWN_KEY, JSON.stringify({ ...liveParking, missing_persons: [] })); } catch { /* storage full or blocked */ }
  return { ...liveParking, source: 'live' };
}

/* The live answer, or null. With maxWaitMs, a slow answer is not waited for: the next refresh picks it up. */
function askForParking(maxWaitMs = 0) {
  parkingRequest ||= requestParking().finally(() => { parkingRequest = null; });
  const answers = [parkingRequest.catch(() => null)];
  if (maxWaitMs) answers.push(new Promise((done) => setTimeout(() => done(null), maxWaitMs)));
  return Promise.race(answers);
}

/* Never throws. */
export async function loadParking() {
  return (await askForParking()) || savedParking();
}

/* Used only while the API gives no answer, for example when Cloudflare's daily limit is used up.
 * The team then updates a Google Sheet published as CSV (its address is "sheet_csv" in
 * data/parking-backup.json) or the lots in that file itself, through GitHub. For each lot the newest
 * update wins, and the page says that it is not live. */
async function savedParking() {
  const known = lastKnownParking();
  if (known.source === 'live') return known;
  const updates = await readBackup();
  const times = [];
  const parking = known.parking.map((pk) => {
    const at = (time) => Date.parse(time) || 0;
    const newest = updates.filter((u) => u.lot === `P${pk.lot_no}`).sort((x, y) => at(y.time) - at(x.time))[0];
    if (!newest || at(newest.time) <= at(pk.last_updated)) return pk;
    times.push(newest.time);
    const lot = { ...pk, ...newest.fields, unconfirmed: false, is_stale: false, last_updated: newest.time };
    if (newest.freePct !== undefined) {
      lot.total_slots = Number(pk.total_slots) > 0 ? Number(pk.total_slots) : 100;
      lot.available_slots = Math.round((lot.total_slots * newest.freePct) / 100);
    }
    if (!lot.availability_status) lot.availability_status = statusFromSpaces(lot);
    return lot;
  });
  if (!times.length) return known;
  const latest = times.sort((x, y) => Date.parse(x) - Date.parse(y)).at(-1);
  return { ...known, parking, updated_at: latest, fetched_at: latest, source: 'backup' };
}

function statusFromSpaces(lot) {
  if (Number(lot.available_slots) <= 0) return 'full';
  return lot.available_slots / lot.total_slots <= 0.45 ? 'filling_up' : 'open';
}

/* Never throws: a file or sheet that cannot be read is skipped. */
async function readBackup() {
  let file;
  try {
    const res = await fetch('./data/parking-backup.json', { cache: 'no-cache' });
    file = res.ok ? await res.json() : null;
  } catch { file = null; }
  const updates = Object.entries(file?.lots || {}).map(([lot, fields]) => ({ lot, fields, time: file.updated_at }));
  if (String(file?.sheet_csv).startsWith('https://docs.google.com/spreadsheets/')) {
    try {
      const tooSlow = new Promise((_, fail) => setTimeout(() => fail(new Error('slow')), 6000));
      const res = await Promise.race([fetch(file.sheet_csv, { cache: 'no-store' }), tooSlow]);
      if (res.ok) updates.push(...readSheet(await res.text()));
    } catch { /* the sheet is unreachable */ }
  }
  // A time in the future is a typing mistake.
  return updates.filter((u) => Date.parse(u.time) < Date.now() + 10 * 60 * 1000);
}

/* Columns: Lot, Parking name, Total spaces, Free %, Status, Last updated (2026-12-31 23:30, India time).
 * Free % is a number from 0 to 100. The total is not read: the website already knows it. */
function readSheet(csv) {
  const rows = csv.split(/\r?\n/).map((line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2]).trim()));
  return rows.flatMap(([lot, , , freeText, statusText, timeText]) => {
    const free = /^\d+(\.\d+)?\s*%?$/.test(freeText || '') ? parseFloat(freeText) : NaN;
    const time = /^(\d{4}-\d\d-\d\d)[ T](\d{1,2}):(\d\d)/.exec(timeText || '');
    if (!/^P\d+$/i.test(lot) || !(free <= 100) || !time) return [];
    const status = (statusText || '').toLowerCase().replace(' ', '_');
    return [{
      lot: lot.toUpperCase(),
      time: `${time[1]}T${time[2].padStart(2, '0')}:${time[3]}:00+05:30`,
      freePct: status === 'full' ? 0 : free,
      fields: {
        availability_status: ['open', 'filling_up', 'full', 'closed'].includes(status) ? status : '',
      },
    }];
  });
}

function lastKnownParking() {
  if (liveParking && navigator.onLine && Date.now() - Date.parse(liveParking.fetched_at) < OUTDATED_AFTER_MS) {
    return { ...liveParking, source: 'live' };
  }
  let known = liveParking;
  if (!known) {
    try { known = JSON.parse(localStorage.getItem(LAST_KNOWN_KEY) || 'null'); } catch { known = null; }
  }
  if (known && Array.isArray(known.parking)) {
    return { ...known, parking: known.parking.map((pk) => ({ ...pk, is_stale: true })), source: 'last_known' };
  }
  return {
    parking: (bundledParking.parking || []).map((pk) => ({ ...pk, unconfirmed: true, availability_status: 'unknown_no_sensor' })),
    two_wheeler_streets: bundledParking.two_wheeler_streets || [],
    updated_at: null,
    fetched_at: null,
    source: 'bundled',
  };
}

// Newest change to any lot. Visitors see this one time on every lot.
let parkingUpdatedAt = null;

/* Puts a parking result into the site data. Returns true when something visible changed. */
export function applyParking(data, result) {
  const { parking, two_wheeler_streets, missing_persons, ...info } = result;
  const seen = (d) => JSON.stringify([d.parking, d.two_wheeler_streets, d.missing_persons, d._parking?.source]);
  const before = seen(data);
  parkingUpdatedAt = info.updated_at || null;
  // Without a live answer nobody knows whether the person was found, so no alert is shown.
  Object.assign(data, { parking, two_wheeler_streets, missing_persons: info.source === 'live' ? missing_persons || [] : [], _parking: info });
  return seen(data) !== before;
}

/* Feeds and browser-saved changes from the earlier version may hold old parking lists. */
function withoutParking(feed) {
  const { parking, two_wheeler_streets, ...rest } = feed;
  return rest;
}

export async function loadMergedData(baseDefaults) {
  // Started first, so parking does not wait for the other files.
  const parkingAnswer = askForParking(4000);
  let base = { ...baseDefaults };
  let source = 'bundled_baseline';
  let lastPublished = null;

  try {
    const res = await fetch('./data/bootstrap.json', { cache: 'no-cache' });
    if (res.ok) {
      const json = await res.json();
      bundledParking = { parking: json.parking, two_wheeler_streets: json.two_wheeler_streets };
      base = { ...base, ...withoutParking(json) };
      lastPublished = json.meta?.last_updated || json.generated_at || null;
    }
  } catch { /* offline or unavailable */ }

  // Try ./data/live.json or custom live_feed_url when online
  const cfg = getSyncConfig();
  const feedUrls = [];
  if (cfg.live_feed_url) feedUrls.push(cfg.live_feed_url);
  feedUrls.push('./data/live.json');

  if (navigator.onLine) {
    for (const url of feedUrls) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res.ok) {
          const live = await res.json();
          if (live && typeof live === 'object') {
            base = { ...base, ...withoutParking(live) };
            source = 'live_remote';
            lastPublished = live.meta?.last_updated || live.published_at || lastPublished;
            break;
          }
        }
      } catch { /* optional live feed */ }
    }
  }

  // Apply browser-published live overrides (admin dashboard immediate publish)
  const localLive = getLocalLiveState();
  if (localLive && typeof localLive === 'object') {
    base = { ...base, ...withoutParking(localLive) };
    source = 'local_published';
    lastPublished = localLive.meta?.last_updated || localLive.published_at || lastPublished;
  }

  const nowIso = new Date().toISOString();
  saveCacheMeta({
    last_synced_at: navigator.onLine ? nowIso : getCacheMeta().last_synced_at,
    last_published_at: lastPublished || nowIso,
    source: navigator.onLine ? source : 'cached_offline',
  });

  applyParking(base, (await parkingAnswer) || (await savedParking()));

  return {
    ...base,
    static_copy: true,
    _meta: getCacheMeta(),
  };
}

export function getParkingSlotStats(pk) {
  const rawTotal = pk?.total_slots;
  const rawAvail = pk?.available_slots;
  const total = rawTotal !== undefined && rawTotal !== null && rawTotal !== '' ? Math.max(0, Math.round(Number(rawTotal))) : 0;
  const hasCapacity = Number.isFinite(total) && total > 0 && !pk?.unconfirmed;
  const isClosed = pk?.availability_status === 'closed' || pk?.status === 'closed';

  if (isClosed) {
    return {
      hasCapacity,
      total: hasCapacity ? total : 0,
      available: 0,
      occupied: hasCapacity ? total : 0,
      pctAvailable: 0,
      pctOccupied: hasCapacity ? 100 : 0,
      level: 'closed',
      label: 'Closed',
      color: '#0D2C4D',
    };
  }

  if (!hasCapacity) {
    return {
      hasCapacity: false,
      total: 0,
      available: 0,
      occupied: 0,
      pctAvailable: 0,
      pctOccupied: 0,
      level: 'unknown',
      label: 'Capacity not set',
      color: '#607688',
    };
  }

  const parsedAvail = rawAvail !== undefined && rawAvail !== null && rawAvail !== '' ? Math.round(Number(rawAvail)) : total;
  const available = Number.isFinite(parsedAvail) ? Math.max(0, Math.min(total, parsedAvail)) : 0;
  const occupied = Math.max(0, total - available);
  const pctAvailable = Math.round((available / total) * 100);
  const pctOccupied = 100 - pctAvailable;

  let level = 'good';
  let label = 'Space Available';
  let color = '#197A42';
  if (available === 0 || pk?.availability_status === 'full') {
    level = 'full';
    label = 'Full';
    color = '#C82333';
  } else if (pctAvailable <= 20) {
    level = 'critical';
    label = 'Almost Full';
    color = '#C82333';
  } else if (pctAvailable <= 45 || pk?.availability_status === 'filling_up' || pk?.availability_status === 'limited') {
    level = 'warn';
    label = 'Filling Up';
    color = '#D97706';
  }

  return { hasCapacity: true, total, available, occupied, pctAvailable, pctOccupied, level, label, color };
}

export function getAggregateParkingStats(parkingList = []) {
  const active = (parkingList || []).filter(isItemPublicVisible);
  let total = 0;
  let available = 0;
  let totalHeavy = 0;
  let totalCars = 0;
  let total2W = 0;
  let openLots = 0;
  let fullLots = 0;
  let closedLots = 0;
  let lotsWithSlots = 0;

  active.forEach((pk) => {
    const s = getParkingSlotStats(pk);
    totalHeavy += Math.max(0, Math.round(Number(pk.capacity_heavy) || 0));
    totalCars += Math.max(0, Math.round(Number(pk.capacity_cars) || 0));
    total2W += Math.max(0, Math.round(Number(pk.capacity_2w) || 0));
    if (s.level === 'closed') {
      closedLots++;
    } else if (s.level === 'full') {
      fullLots++;
    } else {
      openLots++;
    }
    if (s.hasCapacity) {
      total += s.total;
      available += s.available;
      lotsWithSlots++;
    }
  });

  const occupied = Math.max(0, total - available);
  const pctAvailable = total > 0 ? Math.round((available / total) * 100) : 0;
  const pctOccupied = total > 0 ? 100 - pctAvailable : 0;
  let level = 'good';
  let color = '#197A42';
  if (total === 0) {
    level = 'unknown'; color = '#607688';
  } else if (available === 0) {
    level = 'full'; color = '#C82333';
  } else if (pctAvailable <= 20) {
    level = 'critical'; color = '#C82333';
  } else if (pctAvailable <= 45) {
    level = 'warn'; color = '#D97706';
  }

  return {
    totalLots: active.length,
    lotsWithSlots,
    openLots,
    fullLots,
    closedLots,
    total,
    available,
    occupied,
    totalHeavy,
    totalCars,
    total2W,
    pctAvailable,
    pctOccupied,
    level,
    color,
  };
}

export function sortParkingBySpace(parkingList = []) {
  const rank = (pk) => {
    const s = getParkingSlotStats(pk);
    if (s.level === 'closed') return -2;
    if (!s.hasCapacity) return -1;
    return s.pctAvailable;
  };
  return [...parkingList].sort((a, b) => {
    const diff = rank(b) - rank(a);
    if (diff !== 0) return diff;
    return (Number(a.lot_no) || 0) - (Number(b.lot_no) || 0);
  });
}

/* ownTime: show when this lot itself was saved (admin portal) */
export function renderSlotMeterHtml(pk, { compact = false, ownTime = false } = {}) {
  const updated = (!ownTime && parkingUpdatedAt) || pk?.last_updated;
  const s = getParkingSlotStats(pk);
  if (!s.hasCapacity) {
    return `
      <div class="slot-meter slot-meter-unknown ${compact ? 'is-compact' : ''}">
        <div class="slot-meter-head">
          <span class="slot-meter-title">Parking Space</span>
          <span class="slot-meter-badge badge-muted">Status pending</span>
        </div>
        <div class="slot-meter-track"><div class="slot-meter-fill" style="width:0%;background:${s.color}"></div></div>
        <div class="slot-meter-foot"><span>Space availability not yet published.</span></div>
      </div>
    `;
  }
  const heavy = Math.max(0, Math.round(Number(pk?.capacity_heavy) || 0));
  const cars = Math.max(0, Math.round(Number(pk?.capacity_cars) || 0));
  const twoW = Math.max(0, Math.round(Number(pk?.capacity_2w) || 0));
  const split = vehicleSpaceHtml(pk);
  const breakdownChips = split ? '' : [
    heavy > 0 ? `<span class="slot-vchip"><b>Heavy</b></span>` : '',
    cars > 0 ? `<span class="slot-vchip"><b>Cars</b></span>` : '',
    twoW > 0 ? `<span class="slot-vchip"><b>2W</b></span>` : '',
  ].filter(Boolean).join('');

  return `
    <div class="slot-meter slot-meter-${s.level} ${compact ? 'is-compact' : ''} ${split ? 'has-split' : ''}" role="group" aria-label="Parking space availability: ${s.level === 'closed' ? 'Closed' : `${s.pctAvailable}% available`}">
      ${split}
      <div class="slot-meter-head">
        <div class="slot-meter-numbers">
          <strong class="slot-avail-num">${s.level === 'closed' ? '0%' : `${s.pctAvailable}%`}</strong>
          <span class="slot-of">${s.level === 'closed' ? 'closed' : split ? 'overall space available' : 'space available'}</span>
        </div>
        <span class="slot-meter-pct" style="background:${s.color}">${s.level === 'closed' ? 'Closed' : `${s.pctAvailable}% free`}</span>
      </div>
      <div class="slot-meter-track" role="progressbar" aria-valuenow="${s.pctAvailable}" aria-valuemin="0" aria-valuemax="100" aria-label="${s.pctAvailable}% space available">
        <div class="slot-meter-fill" style="width:${s.pctAvailable}%;background:${s.color}"></div>
      </div>
      <div class="slot-meter-foot">
        <span><i class="slot-dot" style="background:${s.color}"></i>${s.label}</span>
        <span>${s.level === 'closed' ? 'Temporarily closed' : `${s.pctOccupied}% occupied`}</span>
      </div>
      ${Number.isFinite(Date.parse(updated)) ? `<div class="slot-updated${pk.is_stale ? ' is-old' : ''}"><span>${ownTime ? 'This lot saved:' : 'Parking last updated:'}</span> ${updateTimeHtml(updated)}</div>` : ''}
      ${breakdownChips ? `<div class="slot-vbreakdown">${breakdownChips}</div>` : ''}
    </div>
  `;
}

export function publishLocalLiveState(fullData, actor = 'admin') {
  const nowIso = new Date().toISOString();
  const payload = {
    meta: {
      ...(fullData.meta || {}),
      last_updated: nowIso,
      published_by: actor,
    },
    published_at: nowIso,
    facilities: fullData.facilities || [],
    parking: fullData.parking || [],
    announcements: fullData.announcements || [],
    shuttle_routes: fullData.shuttle_routes || [],
    new_year_info: fullData.new_year_info || [],
    traffic_diversions: fullData.traffic_diversions || [],
    road_blockings: fullData.road_blockings || [],
    pass_entry_points: fullData.pass_entry_points || [],
    emergency_contacts: fullData.emergency_contacts || [],
    places: fullData.places || [],
    two_wheeler_streets: fullData.two_wheeler_streets || [],
    green_corridors: fullData.green_corridors || [],
    vehicle_passes: fullData.vehicle_passes || [],
    church_arrangements: fullData.church_arrangements || [],
    pending_confirmations: fullData.pending_confirmations || [],
    dos_list: fullData.dos_list || [],
    donts_list: fullData.donts_list || [],
    flag_risks: fullData.flag_risks || [],
    what_if_guide: fullData.what_if_guide || [],
    step_by_step: fullData.step_by_step || [],
    itineraries: fullData.itineraries || [],
    traveller_profiles: fullData.traveller_profiles || [],
  };
  // Parking is saved in the database, never in this browser. The returned payload keeps it for backups.
  localStorage.setItem(LIVE_KEY, JSON.stringify(withoutParking(payload)));
  saveCacheMeta({
    last_synced_at: nowIso,
    last_published_at: nowIso,
    source: 'local_published',
  });
  if (bc) bc.postMessage({ type: 'LIVE_UPDATE', at: nowIso });
  return payload;
}

/* Tells other tabs of this browser to refresh now. */
export function announceUpdate() {
  if (bc) bc.postMessage({ type: 'LIVE_UPDATE', at: new Date().toISOString() });
}

export function clearLocalLiveState() {
  localStorage.removeItem(LIVE_KEY);
  if (bc) bc.postMessage({ type: 'LIVE_UPDATE', at: new Date().toISOString() });
}

export async function publishToRemoteGitHub(payload) {
  const cfg = getSyncConfig();
  if (!cfg.github_repo || !cfg.github_token) {
    throw new Error('GitHub repository (owner/repo) and Personal Access Token are required for remote publishing.');
  }
  const branch = cfg.github_branch || 'main';
  const filePath = cfg.github_path || 'data/live.json';
  const apiUrl = `https://api.github.com/repos/${cfg.github_repo}/contents/${filePath}`;
  const headers = {
    Authorization: `Bearer ${cfg.github_token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  let sha = null;
  const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
  if (getRes.ok) {
    const existing = await getRes.json();
    sha = existing.sha;
  }

  const content = btoa(unescape(encodeURIComponent(JSON.stringify(payload, null, 2))));
  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: `Live update via Puduvai Raksha Operations (${new Date().toISOString()})`,
      content,
      branch,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!putRes.ok) {
    const err = await putRes.text();
    throw new Error(`Remote publish failed (${putRes.status}): ${err}`);
  }
  return await putRes.json();
}

export function onLiveBroadcast(callback) {
  if (!bc) return () => {};
  const handler = (ev) => {
    if (ev.data?.type === 'LIVE_UPDATE') callback(ev.data);
  };
  bc.addEventListener('message', handler);
  return () => bc.removeEventListener('message', handler);
}
