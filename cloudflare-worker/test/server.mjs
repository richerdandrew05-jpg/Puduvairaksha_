// Starts the real Worker with a new, empty local D1 database. Nothing here touches Cloudflare.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
export const ORIGIN = 'https://puduvairaksha.in';
export const PASSWORD = 'local-test-super-passcode';

export async function startWorker({ port = 8799, origins = ORIGIN, existing = null } = {}) {
  const state = mkdtempSync(join(tmpdir(), 'parking-d1-'));
  const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args, '--persist-to', state], { cwd: root, env, encoding: 'utf8' });
  const sql = (command) => JSON.parse(wrangler('d1', 'execute', 'puduvairaksha-db', '--local', '--json', '--command', command))[0].results;
  const runFile = (file) => wrangler('d1', 'execute', 'puduvairaksha-db', '--local', '--file', file, '--yes');
  // Production already has this table, with an administrator's row that the migration must keep.
  if (existing) {
    sql('CREATE TABLE parking_lots (id TEXT PRIMARY KEY, data_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    sql(`INSERT INTO parking_lots (id, data_json) VALUES ('11', '${JSON.stringify(existing)}')`);
  }
  wrangler('d1', 'migrations', 'apply', 'puduvairaksha-db', '--local');
  const child = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(port), '--persist-to', state,
    '--var', `ADMIN_PASSWORD:${PASSWORD}`, '--var', 'SESSION_SECRET:local-test-session-secret-0123456789', '--var', `ADMIN_ORIGINS:${origins}`],
  { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* starting */ }
    if (i > 120) throw new Error(`Worker did not start:\n${output}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  return { url, sql, runFile, log: () => output, stop: () => { process.kill(-child.pid); rmSync(state, { recursive: true, force: true }); } };
}
