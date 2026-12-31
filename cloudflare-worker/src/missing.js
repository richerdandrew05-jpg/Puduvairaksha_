/* Missing person alerts. Each is one row of site_data, with a key that starts with "missing:".
 * The database keeps an alert only while it is needed: taking it down deletes the details and the photo, and
 * the history never holds a name or a description. */
import { ApiError, json } from './http.js';
import { auditStatement } from './auth.js';

const PREFIX = 'missing:';
// ";" is the character after ":", so this range reads only these rows.
export const RANGE = "key >= 'missing:' AND key < 'missing;'";
const ID = /^[a-f0-9]{32}$/;
const MAX_ALERTS = 10;
const MAX_HOURS = 48;
const DATA_IMAGE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_IMAGE_CHARS = 1_500_000;
const TEXTS = { name: [1, 80], age: [0, 20], gender: [0, 20], description: [1, 400], last_seen: [1, 200], seen_at: [0, 60] };

const fail = (field, message) => { throw new ApiError(422, 'invalid_field', message, { field }); };
const gone = () => new ApiError(404, 'not_found', 'This alert no longer exists.');

/* The photo is left out here: it has its own address. */
export const listSql = `SELECT key, json_remove(data_json, '$.photo') AS data_json, json_extract(data_json, '$.photo') IS NOT NULL AS has_photo, updated_at, version FROM site_data WHERE ${RANGE}`;

export function publicAlerts(rows) {
  return rows.map((row) => {
    const id = row.key.slice(PREFIX.length);
    const person = JSON.parse(row.data_json);
    return { ...person, id, photo_url: row.has_photo ? `api/photos/missing-${id}?v=${row.version}` : '' };
  }).filter((p) => Date.parse(p.expires_at) > Date.now()).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function listAlerts(env) {
  // Alerts past their end time are deleted here, not only hidden.
  await env.DB.prepare(`DELETE FROM site_data WHERE ${RANGE} AND json_extract(data_json, '$.expires_at') <= ?`).bind(new Date().toISOString()).run();
  const { results } = await env.DB.prepare(listSql).all();
  return { ok: true, missing_persons: publicAlerts(results).map((p) => ({ ...p, version: results.find((r) => r.key === PREFIX + p.id).version })) };
}

export async function getMissingPhoto(env, id) {
  const row = await env.DB.prepare('SELECT data_json FROM site_data WHERE key = ?').bind(PREFIX + id).first();
  const person = row && JSON.parse(row.data_json);
  const photo = person?.photo && Date.parse(person.expires_at) > Date.now() && person.photo.match(DATA_IMAGE);
  if (!photo) return json({ ok: false, code: 'not_found', error: 'Photo not found.' }, 404);
  return new Response(Uint8Array.from(atob(photo[2]), (c) => c.charCodeAt(0)), {
    headers: { 'Content-Type': photo[1], 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, noimageindex' },
  });
}

function validate(body, before = {}) {
  if (body.confirmed !== true) fail('confirmed', 'Confirm that the police checked this report and the family agreed.');
  const person = {};
  for (const [key, [min, max]] of Object.entries(TEXTS)) {
    const value = typeof body[key] === 'string' ? body[key].trim() : '';
    if (value.length < min) fail(key, `${key.replace('_', ' ')} is required.`);
    if (value.length > max) fail(key, `${key.replace('_', ' ')} is too long (up to ${max} characters).`);
    person[key] = value;
  }
  person.contact = String(body.contact || '').replace(/[\s-]/g, '');
  if (!/^\+?\d{3,13}$/.test(person.contact)) fail('contact', 'Enter a phone number, for example 112.');
  const hours = Number(body.hours);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) fail('hours', `Choose from 1 to ${MAX_HOURS} hours.`);
  person.expires_at = new Date(Date.now() + hours * 3600 * 1000).toISOString();
  // Left out: the photo stays. An empty text: it is removed.
  const photo = body.photo === undefined ? before.photo : body.photo;
  if (photo) {
    if (typeof photo !== 'string' || photo.length > MAX_IMAGE_CHARS || !DATA_IMAGE.test(photo)) fail('photo', 'The photo must be a JPG, PNG or WebP image under about 1 MB.');
    person.photo = photo;
  }
  return person;
}

const record = (env, actor, action, details) => auditStatement(env, actor, { section: 'missing', item: 'Missing person alert', action, details }, true);

export async function createAlert(env, actor, body) {
  const stamp = new Date().toISOString();
  const person = { ...validate(body), created_at: stamp };
  const id = crypto.randomUUID().replaceAll('-', '');
  const [saved] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO site_data (key, data_json, updated_at, version, updated_by) SELECT ?, ?, ?, 1, ? WHERE (SELECT COUNT(*) FROM site_data WHERE ${RANGE}) < ${MAX_ALERTS}`)
      .bind(PREFIX + id, JSON.stringify(person), stamp, actor.username),
    record(env, actor, 'add', `Shown until ${person.expires_at}`),
  ]);
  if (!saved.meta.changes) throw new ApiError(409, 'too_many', `Only ${MAX_ALERTS} alerts can be shown at once. Take one down first.`);
  return { ok: true, id };
}

export async function updateAlert(env, actor, id, body) {
  const row = ID.test(id) && await env.DB.prepare('SELECT data_json, version FROM site_data WHERE key = ?').bind(PREFIX + id).first();
  if (!row) throw gone();
  const before = JSON.parse(row.data_json);
  const person = { ...validate(body, before), created_at: before.created_at };
  const [saved] = await env.DB.batch([
    env.DB.prepare('UPDATE site_data SET data_json = ?, updated_at = ?, version = version + 1, updated_by = ? WHERE key = ? AND version = ?')
      .bind(JSON.stringify(person), new Date().toISOString(), actor.username, PREFIX + id, Number(body.version)),
    record(env, actor, 'edit', `Shown until ${person.expires_at}`),
  ]);
  if (!saved.meta.changes) throw new ApiError(409, 'changed_by_someone_else', 'Not saved: someone else changed this alert. The latest version is now shown, so please try again.');
  return { ok: true, id };
}

export async function deleteAlert(env, actor, id, reason) {
  if (!ID.test(id)) throw gone();
  const [removed] = await env.DB.batch([
    env.DB.prepare('DELETE FROM site_data WHERE key = ?').bind(PREFIX + id),
    record(env, actor, 'delete', reason === 'found' ? 'Person found, alert removed' : 'Alert removed'),
  ]);
  if (!removed.meta.changes) throw gone();
  return { ok: true, id };
}
