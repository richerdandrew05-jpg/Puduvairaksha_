/* Parking records in D1. Each save writes one lot and its history entry in one transaction. */
import { ApiError, json } from './http.js';
import { auditStatement } from './auth.js';
import { listSql, publicAlerts } from './missing.js';
import { LOT_ID, checkComplete, validateLot } from './validate.js';

const parse = (row) => JSON.parse(row.data_json);
const forAdmin = (row) => ({ ...parse(row), version: row.version, updated_by: row.updated_by });

function isPublic(lot) {
  if (lot.disabled || lot.status === 'disabled' || lot.status === 'deleted') return false;
  const expires = lot.expires_at ? Date.parse(lot.expires_at) : NaN;
  return Number.isNaN(expires) || expires >= Date.now();
}

async function readAll(env) {
  const [lots, streets, missing] = await env.DB.batch([
    env.DB.prepare('SELECT id, data_json, updated_at, version, updated_by FROM parking_lots'),
    env.DB.prepare("SELECT data_json, updated_at, version FROM site_data WHERE key = 'two_wheeler_streets'"),
    env.DB.prepare(listSql),
  ]);
  const byLot = (a, b) => a.lot_no - b.lot_no;
  const latest = [...lots.results, ...streets.results].map((r) => new Date(r.updated_at).toISOString()).sort().at(-1) || null;
  return { rows: lots.results, streets: streets.results[0], missing: missing.results, latest, byLot };
}

export async function listPublic(env) {
  const { rows, streets, missing, latest, byLot } = await readAll(env);
  return { ok: true, parking: rows.map(parse).filter(isPublic).sort(byLot), two_wheeler_streets: streets ? parse(streets) : [], missing_persons: publicAlerts(missing), updated_at: latest };
}

export async function listAdmin(env) {
  const { rows, streets, latest, byLot } = await readAll(env);
  return {
    ok: true,
    parking: rows.map(forAdmin).sort(byLot),
    two_wheeler_streets: streets ? parse(streets) : [],
    two_wheeler_streets_version: streets ? streets.version : 0,
    updated_at: latest,
  };
}

async function findRow(env, id) {
  const row = LOT_ID.test(id) && await env.DB.prepare('SELECT id, data_json, version, updated_by FROM parking_lots WHERE id = ?').bind(id).first();
  if (!row) throw new ApiError(404, 'not_found', 'This parking lot no longer exists.');
  return row;
}

export async function getPublic(env, id) {
  const lot = parse(await findRow(env, id));
  if (!isPublic(lot)) throw new ApiError(404, 'not_found', 'This parking lot no longer exists.');
  return { ok: true, parking: lot };
}

/* Photos are named by their content, so a changed photo always gets a new address. */
async function storePhotos(env, lot, uploads) {
  return Promise.all(uploads.map(async ({ key, mime, base64 }) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base64));
    const id = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    lot[key] = `api/photos/${id}`;
    return env.DB.prepare('INSERT INTO parking_photos (id, mime, data_base64, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(id, mime, base64, new Date().toISOString());
  }));
}

export async function getPhoto(env, id) {
  const row = await env.DB.prepare('SELECT mime, data_base64 FROM parking_photos WHERE id = ?').bind(id).first();
  if (!row) return json({ ok: false, code: 'not_found', error: 'Photo not found.' }, 404);
  return new Response(Uint8Array.from(atob(row.data_base64), (c) => c.charCodeAt(0)), {
    headers: { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
}

const slots = (lot) => `P${lot.lot_no} · ${lot.available_slots}/${lot.total_slots} slots · ${lot.availability_status}`;

export async function createLot(env, actor, body) {
  const { lot: input, uploads } = validateLot(body);
  const stamp = new Date().toISOString();
  const lot = { ...input, id: input.id ?? Date.now(), last_updated: stamp, is_stale: false };
  const photos = await storePhotos(env, lot, uploads);
  checkComplete(lot);
  const results = await env.DB.batch([
    ...photos,
    env.DB.prepare('INSERT INTO parking_lots (id, data_json, updated_at, version, updated_by) VALUES (?, ?, ?, 1, ?) ON CONFLICT DO NOTHING')
      .bind(String(lot.id), JSON.stringify(lot), stamp, actor.username),
    auditStatement(env, actor, { section: 'parking', item: lot.name, action: 'add', details: slots(lot) }, true),
  ]);
  if (!results[photos.length].meta.changes) throw new ApiError(409, 'duplicate', 'A parking lot with this ID already exists.');
  return { ok: true, parking: { ...lot, version: 1, updated_by: actor.username } };
}

function expectedVersion(value) {
  const version = Number(value);
  if (!Number.isInteger(version) || version < 1) throw new ApiError(400, 'version_required', 'Send the version of the record you are changing.');
  return version;
}

async function conflict(env, id) {
  const row = await findRow(env, id);
  return new ApiError(409, 'changed_by_someone_else', `Not saved: ${row.updated_by} changed this lot after you opened it. The latest values are now shown, so please check them and try again.`, { parking: forAdmin(row) });
}

export async function updateLot(env, actor, id, body) {
  const version = expectedVersion(body.version);
  const row = await findRow(env, id);
  if (row.version !== version) throw await conflict(env, id);
  const { lot: input, uploads } = validateLot(body);
  const before = parse(row);
  const stamp = new Date().toISOString();
  // Merged over the stored record, so a field the caller does not know about is never lost.
  const lot = { ...before, ...input, id: before.id, last_updated: stamp, is_stale: false };
  const photos = await storePhotos(env, lot, uploads);
  checkComplete(lot);
  const changed = Object.keys(lot).filter((k) => k !== 'last_updated' && lot[k] !== before[k]);
  const results = await env.DB.batch([
    ...photos,
    env.DB.prepare('UPDATE parking_lots SET data_json = ?, updated_at = ?, version = version + 1, updated_by = ? WHERE id = ? AND version = ?')
      .bind(JSON.stringify(lot), stamp, actor.username, id, version),
    auditStatement(env, actor, { section: 'parking', item: lot.name, action: 'edit', details: `${slots(lot)} · changed: ${changed.join(', ') || 'nothing'}`, before: row.data_json }, true),
  ]);
  if (!results[photos.length].meta.changes) throw await conflict(env, id);
  return { ok: true, parking: { ...lot, version: version + 1, updated_by: actor.username } };
}

export async function deleteLot(env, actor, id, versionValue) {
  const version = expectedVersion(versionValue);
  const row = await findRow(env, id);
  const lot = parse(row);
  const [removed] = await env.DB.batch([
    env.DB.prepare('DELETE FROM parking_lots WHERE id = ? AND version = ?').bind(id, version),
    auditStatement(env, actor, { section: 'parking', item: lot.name, action: 'delete', details: `Removed Lot P${lot.lot_no}`, before: row.data_json }, true),
  ]);
  if (!removed.meta.changes) throw await conflict(env, id);
  return { ok: true, id: lot.id };
}

export async function saveStreets(env, actor, body) {
  const version = expectedVersion(body.version);
  const streets = body.two_wheeler_streets;
  if (!Array.isArray(streets) || streets.length > 200 || streets.some((s) => typeof s !== 'string' || !s.trim() || s.length > 150)) {
    throw new ApiError(422, 'invalid_field', 'Each street needs a name of up to 150 characters.', { field: 'two_wheeler_streets' });
  }
  const clean = streets.map((s) => s.trim());
  const [saved] = await env.DB.batch([
    env.DB.prepare("UPDATE site_data SET data_json = ?, updated_at = ?, version = version + 1, updated_by = ? WHERE key = 'two_wheeler_streets' AND version = ?")
      .bind(JSON.stringify(clean), new Date().toISOString(), actor.username, version),
    auditStatement(env, actor, { section: 'parking', item: 'Two-wheeler streets', action: 'edit', details: `${clean.length} streets` }, true),
  ]);
  if (!saved.meta.changes) throw new ApiError(409, 'changed_by_someone_else', 'Not saved: someone else changed the street list. The latest list is now shown, so please try again.');
  return { ok: true, two_wheeler_streets: clean, two_wheeler_streets_version: version + 1 };
}
