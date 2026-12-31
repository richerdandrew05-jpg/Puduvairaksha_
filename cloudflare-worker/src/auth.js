/* Administrator sign-in, sessions, rate limiting and accounts.
 * - The Super Admin signs in with the ADMIN_PASSWORD secret.
 * - Further admins live in D1. Their passcodes are stored as HMAC-SHA256 keyed with SESSION_SECRET,
 *   so a copy of the database alone cannot be used to guess them.
 * - Changing a passcode, a role or SESSION_SECRET ends the sessions that depended on it. */
import { ApiError } from './http.js';

const COOKIE = '__Host-pr_admin';
const SESSION_SECONDS = 8 * 60 * 60;
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW = 15 * 60;
const MIN_PASSCODE = 10;

export const ROLES = {
  primary_admin: ['users', 'facilities', 'parking', 'places', 'maps', 'announcements', 'shuttles', 'newyear', 'emergency', 'guides', 'publish', 'audit'],
  traffic_ops: ['parking', 'places', 'maps', 'shuttles', 'newyear', 'announcements', 'publish', 'audit'],
  facility_ops: ['facilities', 'places', 'maps', 'emergency', 'announcements', 'guides', 'publish', 'audit'],
  viewer_restricted: ['audit'],
};
const SUPER_NAME = 'Primary Administrator';

const now = () => Math.floor(Date.now() / 1000);
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const random = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

async function hmac(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
function sameText(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  return x.length === y.length && crypto.subtle.timingSafeEqual(x, y);
}

function requireSecrets(env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
    throw new ApiError(503, 'not_configured', 'Sign-in is not set up yet: the ADMIN_PASSWORD and SESSION_SECRET secrets are missing on the API Worker.');
  }
}
const superName = (env) => String(env.SUPER_ADMIN_USERNAME || 'superadmin').toLowerCase();

/* The account and a fingerprint of its current credential. */
async function findAccount(env, username) {
  if (username === superName(env)) {
    return { username, name: SUPER_NAME, role: 'primary_admin', status: 'active', salt: 'super', hash: await hmac(env, `pass:super:${env.ADMIN_PASSWORD}`) };
  }
  return env.DB.prepare('SELECT username, name, role, status, salt, hash FROM admin_users WHERE username = ?').bind(username).first();
}

const publicSession = (a, expires) => ({
  username: a.username,
  name: a.name,
  role: a.role,
  status: a.status,
  permissions: a.status === 'restricted' ? ['audit'] : ROLES[a.role] || [],
  expires_at: new Date(expires * 1000).toISOString(),
});

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

/* Every request that changes something must come from the website itself (CSRF protection). */
export function requireOrigin(request, env) {
  const allowed = String(env.ADMIN_ORIGINS || '').split(',').map((s) => s.trim());
  if (!allowed.includes(request.headers.get('Origin') || '')) {
    throw new ApiError(403, 'origin_not_allowed', 'Admin changes are accepted only from the official website address.');
  }
}

async function clientKey(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  // One IPv6 household or phone holds a whole /64, so count that as one client.
  const group = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
  return hmac(env, `ip:${group}`);
}

export async function login(request, env, body) {
  requireSecrets(env);
  const client = await clientKey(request, env);
  const windowStart = now() - LOGIN_WINDOW;
  const tooMany = () => new ApiError(429, 'too_many_attempts', 'Too many sign-in attempts. Please wait 15 minutes and try again.');
  const seen = await env.DB.prepare('SELECT attempts FROM login_attempts WHERE client = ? AND window_start > ?').bind(client, windowStart).first();
  if (seen && seen.attempts >= LOGIN_LIMIT) throw tooMany();
  // Counted before the passcode is checked, so parallel guesses cannot slip past the limit.
  const counted = await env.DB.prepare(`INSERT INTO login_attempts (client, attempts, window_start) VALUES (?1, 1, ?2)
    ON CONFLICT(client) DO UPDATE SET
      attempts = CASE WHEN window_start > ?3 THEN attempts + 1 ELSE 1 END,
      window_start = CASE WHEN window_start > ?3 THEN window_start ELSE ?2 END
    RETURNING attempts`).bind(client, now(), windowStart).first();
  if (counted.attempts > LOGIN_LIMIT) throw tooMany();

  const username = String(body.username || '').trim().toLowerCase().slice(0, 64);
  const password = String(body.password || '').slice(0, 512);
  const account = await findAccount(env, username);
  const candidate = await hmac(env, `pass:${account?.salt || 'none'}:${password}`);
  if (!account || !sameText(candidate, account.hash)) throw new ApiError(401, 'invalid_login', 'Invalid username or passcode.');
  if (account.status === 'revoked') throw new ApiError(403, 'revoked', 'Access revoked by Primary Administrator.');

  const token = random(32);
  const expires = now() + SESSION_SECONDS;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO parking_admin_sessions (token_hash, username, credential, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await hmac(env, `session:${token}`), account.username, account.hash, expires, new Date().toISOString()),
    env.DB.prepare('DELETE FROM login_attempts WHERE client = ? OR window_start <= ?').bind(client, windowStart),
    env.DB.prepare('DELETE FROM parking_admin_sessions WHERE expires_at <= ?').bind(now()),
    auditStatement(env, account, { section: 'auth', item: account.username, action: 'login', details: 'Signed into Operations Console' }),
  ]);
  return { session: publicSession(account, expires), cookie: cookie(token, SESSION_SECONDS) };
}

function readToken(request) {
  const match = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})(?:;|$)`));
  return match ? match[1] : '';
}

export async function getSession(request, env) {
  const token = readToken(request);
  if (!token || !env.ADMIN_PASSWORD || !env.SESSION_SECRET) return null;
  const row = await env.DB.prepare('SELECT username, credential, expires_at FROM parking_admin_sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(await hmac(env, `session:${token}`), now()).first();
  if (!row) return null;
  const account = await findAccount(env, row.username);
  if (!account || account.status === 'revoked' || !sameText(account.hash, row.credential)) return null;
  return publicSession(account, row.expires_at);
}

export async function requirePermission(request, env, permission) {
  const session = await getSession(request, env);
  if (!session) throw new ApiError(401, 'sign_in_required', 'Your session has ended. Please sign in again.');
  if (!session.permissions.includes(permission)) throw new ApiError(403, 'not_permitted', 'Your account does not have permission for this action.');
  return session;
}

export async function logout(request, env) {
  const token = readToken(request);
  if (token && env.SESSION_SECRET) {
    const session = await getSession(request, env);
    const work = [env.DB.prepare('DELETE FROM parking_admin_sessions WHERE token_hash = ?').bind(await hmac(env, `session:${token}`))];
    if (session) work.push(auditStatement(env, session, { section: 'auth', item: session.username, action: 'logout', details: 'Signed out' }));
    await env.DB.batch(work);
  }
  return cookie('', 0);
}

/* `onlyIfChanged` records the entry only when the statement before it in the batch changed a row. */
export function auditStatement(env, actor, { section, item, action, details = '', before = null }, onlyIfChanged = false) {
  return env.DB.prepare(`INSERT INTO audit_log (at, actor, role, section, item_name, action, details, before_json)
    SELECT ?, ?, ?, ?, ?, ?, ?, ? ${onlyIfChanged ? 'WHERE changes() > 0' : ''}`)
    .bind(new Date().toISOString(), actor.username, actor.role, section, String(item).slice(0, 200), String(action).slice(0, 40), String(details).slice(0, 500), before);
}

/* The Super Admin sees everyone's activity, other admins see their own. */
export async function listAudit(env, session) {
  const all = session.role === 'primary_admin';
  const { results } = await env.DB.prepare(`SELECT id, at AS timestamp, actor, role, section, item_name AS itemName, action, details
    FROM audit_log WHERE ?1 = 1 OR actor = ?2 ORDER BY id DESC LIMIT 300`).bind(all ? 1 : 0, session.username).all();
  return results;
}

/* ---- Accounts, managed from the existing Users & Access tab ---- */
export async function listUsers(env) {
  const { results } = await env.DB.prepare('SELECT username, name, role, status, created_at, invited_by FROM admin_users ORDER BY created_at').all();
  return [{ username: superName(env), name: SUPER_NAME, role: 'primary_admin', status: 'active', managed_by_secret: true }, ...results];
}

function checkPasscode(value) {
  if (typeof value !== 'string' || value.length < MIN_PASSCODE || value.length > 512) {
    throw new ApiError(422, 'invalid_field', `Passcode must be at least ${MIN_PASSCODE} characters.`, { field: 'password' });
  }
}

export async function createUser(env, actor, body) {
  const username = String(body.username || '').trim().toLowerCase();
  const name = String(body.name || username).trim().slice(0, 80);
  if (!/^[a-z0-9_.-]{3,24}$/.test(username)) throw new ApiError(422, 'invalid_field', 'Username must be 3–24 characters (letters, numbers, _, ., -).', { field: 'username' });
  if (!ROLES[body.role] || body.role === 'primary_admin') throw new ApiError(422, 'invalid_field', 'Choose one of the listed roles.', { field: 'role' });
  checkPasscode(body.password);
  if (username === superName(env)) throw new ApiError(409, 'duplicate', 'An account with that username already exists.');
  const salt = random(16);
  const [added] = await env.DB.batch([
    env.DB.prepare('INSERT INTO admin_users (username, name, role, status, salt, hash, created_at, invited_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(username, name, body.role, 'active', salt, await hmac(env, `pass:${salt}:${body.password}`), new Date().toISOString(), actor.username),
    auditStatement(env, actor, { section: 'users', item: username, action: 'invite', details: `Invited ${name} as ${body.role}` }, true),
  ]);
  if (!added.meta.changes) throw new ApiError(409, 'duplicate', 'An account with that username already exists.');
}

export async function updateUser(env, actor, username, body) {
  if (username === superName(env)) throw new ApiError(409, 'managed_by_secret', 'The Primary Administrator passcode is changed in Cloudflare, under the ADMIN_PASSWORD secret.');
  const user = await env.DB.prepare('SELECT status, role, salt, hash FROM admin_users WHERE username = ?').bind(username).first();
  if (!user) throw new ApiError(404, 'not_found', 'User not found.');
  const changed = [];
  if (body.status !== undefined) {
    if (!['active', 'restricted', 'revoked'].includes(body.status)) throw new ApiError(422, 'invalid_field', 'Unknown account status.', { field: 'status' });
    user.status = body.status;
    changed.push(`Status=${body.status}`);
  }
  if (body.password !== undefined) {
    checkPasscode(body.password);
    user.salt = random(16);
    user.hash = await hmac(env, `pass:${user.salt}:${body.password}`);
    changed.push('Updated passcode');
  }
  if (!changed.length) throw new ApiError(400, 'nothing_to_change', 'Nothing to change.');
  await env.DB.batch([
    env.DB.prepare('UPDATE admin_users SET status = ?, salt = ?, hash = ? WHERE username = ?').bind(user.status, user.salt, user.hash, username),
    auditStatement(env, actor, { section: 'users', item: username, action: 'access_change', details: changed.join(', ') }),
  ]);
}
