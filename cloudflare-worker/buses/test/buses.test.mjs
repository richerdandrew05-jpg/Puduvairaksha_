// Runs the real Worker locally. Nothing here touches Cloudflare.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const cwd = new URL('..', import.meta.url).pathname;
const children = [];
function start(port, endsAt) {
  const child = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(port), '--inspector-port', String(port + 100),
    '--persist-to', mkdtempSync(join(tmpdir(), 'buses-')), '--var', `SENDER_KEY_SHA256:${createHash('sha256').update('test-key').digest('hex')}`, '--var', `ENDS_AT:${endsAt}`],
  { cwd, detached: true, stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  children.push(child);
  return `http://127.0.0.1:${port}/api/buses`;
}
async function up(url) {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url)).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Worker did not start');
}
const live = start(8811, '2099-01-01T00:00:00Z');
const over = start(8812, '2020-01-01T00:00:00Z');
before(() => Promise.all([up(live), up(over)]));
after(() => children.forEach((c) => process.kill(-c.pid)));

const post = (url, body, key = 'test-key') => fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const at = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();

test('rejects a wrong key and bad data', async () => {
  assert.equal((await post(live, { buses: [] }, 'wrong')).status, 401);
  assert.equal((await fetch(live, { method: 'POST', body: '{"buses":[]}' })).status, 401);
  assert.equal((await post(live, 'nonsense')).status, 400);
  assert.equal((await post(live, {})).status, 400);
});

test('accepts the key in the body, for a sender in a browser tab', async () => {
  const send = (key) => fetch(live, { method: 'POST', body: JSON.stringify({ key, buses: [] }) });
  assert.equal((await send('wrong')).status, 401);
  assert.equal((await send('test-key')).status, 200);
});

test('publishes only fresh buses in the shuttle area, without vehicle numbers', async () => {
  const good = { lat: 11.917316, lon: 79.826637, at: at(1), moving: true };
  const res = await post(live, { buses: [
    { ...good, vehicle_number: 'SECRET-PLATE' },
    { ...good, lat: 11.9559, lon: 79.7858 }, // depot
    { ...good, at: at(20) },
    { ...good, at: at(-10) },
    { ...good, lat: 'x' },
    null,
  ] });
  assert.deepEqual(await res.json(), { ok: true, shown: 1 });
  await new Promise((r) => setTimeout(r, 16000)); // the short cache
  const text = await (await fetch(live)).text();
  assert.ok(!text.includes('SECRET-PLATE'));
  assert.deepEqual(JSON.parse(text).buses, [{ lat: 11.91732, lon: 79.82664, at: good.at, moving: true }]);
});

test('stops by itself after the end time', async () => {
  assert.equal((await post(over, { buses: [] })).status, 410);
  assert.deepEqual(await (await fetch(over)).json(), { ok: true, ended: true, buses: [] });
});
