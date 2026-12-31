import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { ORIGIN, PASSWORD, startWorker } from './server.mjs';

const source = JSON.parse(readFileSync(new URL('../../data/bootstrap.json', import.meta.url), 'utf8'));
let server;
let superCookie;
before(async () => { server = await startWorker(); });
after(() => server?.stop());

async function call(method, path, { body, cookie, origin = ORIGIN, headers = {}, raw } = {}) {
  const res = await fetch(server.url + path, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(body || raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const type = res.headers.get('Content-Type') || '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : await res.arrayBuffer() };
}
async function signIn(username, password, headers) {
  const res = await call('POST', '/api/admin/login', { body: { username, password }, headers });
  return { ...res, cookie: (res.headers.get('Set-Cookie') || '').split(';')[0] };
}
const publicLots = async () => (await call('GET', '/api/parking')).body.parking;
const adminLot = async (id) => (await call('GET', '/api/admin/parking', { cookie: superCookie })).body.parking.find((p) => String(p.id) === String(id));
const newLot = (extra = {}) => ({ id: 'test-lot', lot_no: 99, name: 'Test Lot', lat: 11.93, lon: 79.82, vehicle_types: '4W,2W', total_slots: 100, available_slots: 40, availability_status: 'open', status: 'announced', ...extra });

test('migration keeps all ten lots with every field unchanged', async () => {
  const rows = server.sql('SELECT id, data_json FROM parking_lots ORDER BY CAST(id AS INTEGER)');
  assert.equal(rows.length, 10);
  assert.deepEqual(rows.map((r) => JSON.parse(r.data_json)), source.parking);
  assert.deepEqual(rows.map((r) => r.id), source.parking.map((p) => String(p.id)));
  const res = await call('GET', '/api/parking');
  assert.deepEqual(res.body.two_wheeler_streets, source.two_wheeler_streets);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
});

test('health and single lot', async () => {
  const health = await call('GET', '/api/health');
  assert.equal(health.body.database, 'connected');
  assert.equal((await call('GET', '/api/parking/11')).body.parking.name, source.parking[0].name);
  assert.equal((await call('GET', '/api/parking/nope')).status, 404);
  assert.equal((await call('DELETE', '/api/parking')).status, 405);
});

test('unauthorised requests are rejected and change nothing', async () => {
  assert.equal((await call('GET', '/api/admin/parking')).status, 401);
  assert.equal((await call('POST', '/api/admin/parking', { body: newLot() })).status, 401);
  assert.equal((await call('PUT', '/api/admin/parking/11', { body: { version: 1, name: 'Hacked' } })).status, 401);
  assert.equal((await call('DELETE', '/api/admin/parking/11?version=1', { cookie: `__Host-pr_admin=${'a'.repeat(64)}` })).status, 401);
  assert.equal((await call('GET', '/api/admin/session')).status, 401);
  assert.equal((await publicLots()).length, 10);
});

test('sign-in sets a protected cookie and never returns secrets', async () => {
  assert.equal((await signIn('superadmin', 'wrong')).status, 401);
  assert.equal((await signIn('nobody', PASSWORD)).status, 401);
  const res = await signIn('superadmin', PASSWORD);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Set-Cookie'), /^__Host-pr_admin=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800$/);
  assert.ok(!JSON.stringify(res.body).includes(PASSWORD));
  superCookie = res.cookie;
  const token = superCookie.split('=')[1];
  assert.equal(server.sql(`SELECT COUNT(*) AS n FROM parking_admin_sessions WHERE token_hash = '${token}'`)[0].n, 0);
  assert.equal((await call('GET', '/api/admin/session', { cookie: superCookie })).body.session.role, 'primary_admin');
});

test('changes from another website are refused (CSRF)', async () => {
  for (const origin of ['https://evil.example', 'https://puduvairaksha.in.evil.example', '']) {
    assert.equal((await call('POST', '/api/admin/parking', { body: newLot(), cookie: superCookie, origin })).status, 403);
  }
  assert.equal((await call('GET', '/api/admin/parking', { cookie: superCookie })).headers.get('Access-Control-Allow-Origin'), null);
});

test('add, edit, delete are visible publicly at once and recorded', async () => {
  const added = await call('POST', '/api/admin/parking', { body: newLot({ charges: '₹50', gate_note: 'kept' }), cookie: superCookie });
  assert.equal(added.status, 201);
  assert.equal(server.sql("SELECT COUNT(*) AS n FROM parking_lots WHERE id = 'test-lot'")[0].n, 1);
  assert.equal((await publicLots()).length, 11);
  assert.equal((await call('POST', '/api/admin/parking', { body: newLot(), cookie: superCookie })).status, 409);

  const edited = await call('PUT', '/api/admin/parking/test-lot', { body: { version: 1, name: 'Renamed', available_slots: 5 }, cookie: superCookie });
  assert.equal(edited.body.parking.version, 2);
  const seen = (await publicLots()).find((p) => p.id === 'test-lot');
  assert.deepEqual([seen.name, seen.available_slots, seen.charges, seen.gate_note], ['Renamed', 5, '₹50', 'kept']);

  assert.equal((await call('DELETE', '/api/admin/parking/test-lot?version=1', { cookie: superCookie })).status, 409);
  assert.equal((await call('DELETE', '/api/admin/parking/test-lot?version=2', { cookie: superCookie })).status, 200);
  assert.equal((await publicLots()).length, 10);
  assert.equal((await call('GET', '/api/parking/test-lot')).status, 404);
  const actions = (await call('GET', '/api/admin/audit', { cookie: superCookie })).body.audit.filter((a) => a.section === 'parking').map((a) => a.action);
  assert.deepEqual(actions, ['delete', 'edit', 'add']);
});

test('two admins saving the same lot: exactly one wins', async () => {
  const { version } = await adminLot(12);
  const saves = await Promise.all([1, 2, 3, 4].map((n) => call('PUT', '/api/admin/parking/12', { body: { version, available_slots: n }, cookie: superCookie })));
  assert.deepEqual(saves.map((s) => s.status).sort(), [200, 409, 409, 409]);
  const winner = saves.find((s) => s.status === 200).body.parking.available_slots;
  const stored = await adminLot(12);
  assert.deepEqual([stored.available_slots, stored.version], [winner, version + 1]);
  assert.equal(server.sql(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'edit' AND item_name = '${stored.name.replaceAll("'", "''")}'`)[0].n, 1);
  assert.equal((await call('PUT', '/api/admin/parking/12', { body: { available_slots: 1 }, cookie: superCookie })).status, 400);
});

test('invalid values are refused and not stored', async () => {
  const { version } = await adminLot(13);
  const before = JSON.stringify(await adminLot(13));
  const bad = [{ available_slots: 999999 }, { available_slots: -1 }, { total_slots: 1.5 }, { lat: 91 }, { lon: 'x' }, { name: '  ' }, { vehicle_types: 'plane' }, { status: 'odd' },
    { availability_status: 'odd' }, { driving_url: 'javascript:alert(1)' }, { qr_url: 'https://x.in/"onclick="' }, { photo_url: 'data:text/html;base64,AAAA' }, { map_url: 'assets/../x' }, { expires_at: 'soon' }, { 'Bad-Key': 1 }];
  for (const change of bad) {
    const res = await call('PUT', '/api/admin/parking/13', { body: { version, ...change }, cookie: superCookie });
    assert.equal(res.status, 422, JSON.stringify(change));
    assert.ok(res.body.error && res.body.field);
  }
  assert.equal(JSON.stringify(await adminLot(13)), before);
  assert.equal((await call('PUT', '/api/admin/parking/13', { raw: '{oops', cookie: superCookie })).status, 400);
  assert.equal((await call('POST', '/api/admin/parking', { body: { name: 'No fields' }, cookie: superCookie })).status, 422);
});

test('disabled and expired lots are hidden from visitors', async () => {
  for (const change of [{ disabled: true }, { disabled: false, expires_at: '2020-01-01T00:00:00Z' }]) {
    const { version } = await adminLot(14);
    await call('PUT', '/api/admin/parking/14', { body: { version, ...change }, cookie: superCookie });
    assert.equal((await publicLots()).some((p) => p.id === 14), false);
    assert.equal((await call('GET', '/api/parking/14')).status, 404);
  }
  const { version } = await adminLot(14);
  await call('PUT', '/api/admin/parking/14', { body: { version, expires_at: '' }, cookie: superCookie });
  assert.equal((await publicLots()).length, 10);
});

test('uploaded photos are stored separately and served', async () => {
  const { version } = await adminLot(15);
  const res = await call('PUT', '/api/admin/parking/15', { body: { version, photo_url: 'data:image/png;base64,iVBORw0KGgo=' }, cookie: superCookie });
  assert.match(res.body.parking.photo_url, /^api\/photos\/[a-f0-9]{32}$/);
  const photo = await call('GET', `/${res.body.parking.photo_url}`);
  assert.equal(photo.headers.get('Content-Type'), 'image/png');
  assert.equal(Buffer.from(photo.body).toString('base64'), 'iVBORw0KGgo=');
});

const alert = (extra = {}) => ({ name: 'Test Child', age: '8', gender: 'Girl', description: 'Red shirt', last_seen: 'Beach', seen_at: '10 PM', contact: '112', hours: 12, confirmed: true, photo: 'data:image/png;base64,iVBORw0KGgo=', ...extra });

test('missing person alerts: shown, edited, and fully deleted', async () => {
  const people = async () => (await call('GET', '/api/parking')).body.missing_persons;
  const updated = (await call('GET', '/api/parking')).body.updated_at;
  assert.deepEqual(await people(), []);
  assert.equal((await call('POST', '/api/admin/missing', { body: alert() })).status, 401);
  assert.equal((await call('POST', '/api/admin/missing', { body: alert(), cookie: superCookie, origin: 'https://evil.example' })).status, 403);
  for (const bad of [{ confirmed: false }, { name: ' ' }, { contact: 'javascript:1' }, { hours: 900 }, { photo: 'data:text/html;base64,AAAA' }, { description: 'x'.repeat(401) }]) {
    assert.equal((await call('POST', '/api/admin/missing', { body: alert(bad), cookie: superCookie })).status, 422, JSON.stringify(bad).slice(0, 40));
  }
  const { id } = (await call('POST', '/api/admin/missing', { body: alert(), cookie: superCookie })).body;
  const [seen] = await people();
  assert.deepEqual([seen.name, seen.contact, 'photo' in seen, 'version' in seen], ['Test Child', '112', false, false]);
  assert.equal((await call('GET', '/api/parking')).body.updated_at, updated); // parking times are not touched
  const photo = await call('GET', `/${seen.photo_url}`);
  assert.deepEqual([photo.status, photo.headers.get('Content-Type'), photo.headers.get('Cache-Control')], [200, 'image/png', 'private, no-store']);

  const edit = (version) => call('PUT', `/api/admin/missing/${id}`, { body: alert({ photo: undefined, description: 'Blue shirt', version }), cookie: superCookie });
  assert.equal((await edit(1)).status, 200);
  assert.equal((await edit(1)).status, 409);
  assert.deepEqual([(await people())[0].description, (await call('GET', `/${seen.photo_url}`)).status], ['Blue shirt', 200]);

  assert.equal((await call('DELETE', `/api/admin/missing/${id}?reason=found`, { cookie: superCookie })).status, 200);
  assert.deepEqual([await people(), (await call('GET', `/${seen.photo_url}`)).status], [[], 404]);
  assert.equal(server.sql("SELECT COUNT(*) AS n FROM site_data WHERE data_json LIKE '%Test Child%'")[0].n, 0);
  assert.equal(server.sql("SELECT COUNT(*) AS n FROM audit_log WHERE item_name || details || COALESCE(before_json, '') LIKE '%Test Child%'")[0].n, 0);

  await call('POST', '/api/admin/missing', { body: alert(), cookie: superCookie });
  server.sql("UPDATE site_data SET data_json = json_set(data_json, '$.expires_at', '2020-01-01T00:00:00.000Z') WHERE key LIKE 'missing:%'");
  assert.deepEqual(await people(), []);
  await call('GET', '/api/admin/missing', { cookie: superCookie });
  assert.equal(server.sql("SELECT COUNT(*) AS n FROM site_data WHERE key LIKE 'missing:%'")[0].n, 0);
});

test('street list saves with conflict protection', async () => {
  const save = (version, list) => call('PUT', '/api/admin/two-wheeler-streets', { body: { version, two_wheeler_streets: list }, cookie: superCookie });
  assert.equal((await save(1, ['One Street'])).status, 200);
  assert.equal((await save(1, ['Other'])).status, 409);
  assert.deepEqual((await call('GET', '/api/parking')).body.two_wheeler_streets, ['One Street']);
});

test('roles: admins edit but cannot delete lots or manage users; revoking ends the session', async () => {
  const invite = (body) => call('POST', '/api/admin/users', { body, cookie: superCookie });
  assert.equal((await invite({ username: 'parking1', name: 'Desk 1', role: 'traffic_ops', password: 'short' })).status, 422);
  assert.equal((await invite({ username: 'parking1', name: 'Desk 1', role: 'primary_admin', password: 'long-enough-1' })).status, 422);
  assert.equal((await invite({ username: 'parking1', name: 'Desk 1', role: 'traffic_ops', password: 'long-enough-1' })).status, 201);
  assert.equal((await invite({ username: 'desk2', name: 'Desk 2', role: 'facility_ops', password: 'long-enough-2' })).status, 201);

  const { cookie } = await signIn('parking1', 'long-enough-1');
  const { version } = await adminLot(16);
  assert.equal((await call('PUT', '/api/admin/parking/16', { body: { version, available_slots: 7 }, cookie })).status, 200);
  assert.equal((await call('DELETE', `/api/admin/parking/16?version=${version + 1}`, { cookie })).status, 403);
  assert.equal((await call('GET', '/api/admin/users', { cookie })).status, 403);
  assert.deepEqual([...new Set((await call('GET', '/api/admin/audit', { cookie })).body.audit.map((a) => a.actor))], ['parking1']);
  const desk2 = await signIn('desk2', 'long-enough-2');
  assert.equal((await call('GET', '/api/admin/parking', { cookie: desk2.cookie })).status, 403);

  assert.equal((await call('PUT', '/api/admin/users/parking1', { body: { password: 'changed-passcode' }, cookie: superCookie })).status, 200);
  assert.equal((await call('GET', '/api/admin/session', { cookie })).status, 401);
  const again = await signIn('parking1', 'changed-passcode');
  assert.equal((await call('PUT', '/api/admin/users/parking1', { body: { status: 'revoked' }, cookie: superCookie })).status, 200);
  assert.equal((await call('GET', '/api/admin/session', { cookie: again.cookie })).status, 401);
  const users = await call('GET', '/api/admin/users', { cookie: superCookie });
  assert.ok(users.body.users.every((u) => !('hash' in u) && !('salt' in u)));
});

test('repeating the migration changes nothing and does not bring back a deleted lot', async () => {
  const { version } = await adminLot(20);
  assert.equal((await call('DELETE', `/api/admin/parking/20?version=${version}`, { cookie: superCookie })).status, 200);
  const dump = () => JSON.stringify(server.sql('SELECT * FROM parking_lots ORDER BY id')) + JSON.stringify(server.sql('SELECT * FROM site_data ORDER BY key'));
  const before = dump();
  server.runFile('migrations/0001_init.sql');
  server.runFile('migrations/0003_seed_parking.sql');
  assert.equal(dump(), before);
});

test('signing out ends the session; expired sessions are refused', async () => {
  const { cookie } = await signIn('superadmin', PASSWORD);
  assert.equal((await call('POST', '/api/admin/logout', { cookie })).status, 200);
  assert.equal((await call('GET', '/api/admin/session', { cookie })).status, 401);
  const other = await signIn('superadmin', PASSWORD);
  server.sql('UPDATE parking_admin_sessions SET expires_at = 1');
  assert.equal((await call('GET', '/api/admin/parking', { cookie: other.cookie })).status, 401);
});

test('repeated wrong passcodes are blocked, even when sent together', async () => {
  const tries = await Promise.all(Array.from({ length: 14 }, () => signIn('superadmin', 'guess')));
  assert.equal(tries.filter((t) => t.status === 401).length, 10);
  assert.equal(tries.filter((t) => t.status === 429).length, 4);
  assert.equal((await signIn('superadmin', PASSWORD)).status, 429);
});

test('migrating over an existing parking_lots table keeps its rows', async () => {
  const kept = { ...source.parking[0], available_slots: 123 };
  const second = await startWorker({ port: 8798, existing: kept });
  try {
    const { parking } = await (await fetch(`${second.url}/api/parking`)).json();
    assert.equal(parking.length, 10);
    assert.deepEqual(parking.find((p) => p.id === 11), kept);
    assert.equal(second.sql("SELECT version FROM parking_lots WHERE id = '11'")[0].version, 1);
  } finally {
    second.stop();
  }
});
