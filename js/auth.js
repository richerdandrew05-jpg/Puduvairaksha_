/* Puduvai Raksha — Role-Based Admin Authentication & Activity Audit Log
 * - Exactly 3 authorised accounts by default:
 *   1. primary_admin (Primary Administrator — full control)
 *   2. traffic_ops   (Traffic & Parking Officer)
 *   3. facility_ops  (Facilities & Safety Officer)
 * - Primary Administrator can invite additional users, grant, restrict, or revoke access.
 * - Individual salted SHA-256 authentication + persistent activity history.
 */

const USERS_KEY = 'pr_admin_users_v1';
const SESSION_KEY = 'pr_admin_session_v1';
const AUDIT_KEY = 'pr_admin_audit_v1';

export const ROLES = {
  primary_admin: {
    label: 'Primary Administrator',
    permissions: ['users', 'facilities', 'parking', 'places', 'maps', 'announcements', 'shuttles', 'newyear', 'emergency', 'guides', 'publish', 'audit'],
  },
  traffic_ops: {
    label: 'Traffic & Parking Officer',
    permissions: ['parking', 'places', 'maps', 'shuttles', 'newyear', 'announcements', 'publish', 'audit'],
  },
  facility_ops: {
    label: 'Facilities & Safety Officer',
    permissions: ['facilities', 'places', 'maps', 'emergency', 'announcements', 'guides', 'publish', 'audit'],
  },
  viewer_restricted: {
    label: 'Restricted Operator (Read-Only)',
    permissions: ['audit'],
  },
};

async function sha256Hex(text) {
  if (window.crypto && window.crypto.subtle) {
    const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback for non-secure contexts (non-localhost HTTP)
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function ensureDefaultUsers() {
  let users = null;
  try { users = JSON.parse(localStorage.getItem(USERS_KEY) || 'null'); } catch { users = null; }
  if (Array.isArray(users) && users.length >= 3) return users;

  // Exactly 3 authorised accounts by default (stored as salted hashes, not plaintext)
  const defaults = [
    {
      username: 'admin1',
      name: 'Primary Administrator',
      role: 'primary_admin',
      salt: 'pr-salt-1',
      hash: '7f8fc53deff53eba0ef87e824bfee13c404e64b2809bb49c87cb2bc0a877c564',
      fallbackHash: 'f79db23b',
    },
    {
      username: 'traffic1',
      name: 'Traffic & Parking Officer',
      role: 'traffic_ops',
      salt: 'pr-salt-2',
      hash: '27ad5268d7a7762e1468258714d211b6f5c9c16be6e59344b713260510ed9aea',
      fallbackHash: '497c637b',
    },
    {
      username: 'facility1',
      name: 'Facilities & Safety Officer',
      role: 'facility_ops',
      salt: 'pr-salt-3',
      hash: '51c517bf4f916aea93a4cd89e9829cee75447e0f2468f50f8b7bd309d3471e01',
      fallbackHash: 'b32784a6',
    },
  ];

  const hasSubtle = Boolean(window.crypto && window.crypto.subtle);
  const built = defaults.map((u) => ({
    id: u.username,
    username: u.username,
    name: u.name,
    role: u.role,
    permissions: [...ROLES[u.role].permissions],
    status: 'active',
    salt: u.salt,
    hash: hasSubtle ? u.hash : u.fallbackHash,
    created_at: '2026-12-29T00:00:00Z',
    invited_by: 'system_default',
  }));
  localStorage.setItem(USERS_KEY, JSON.stringify(built));
  return built;
}

export async function getUsers() {
  return await ensureDefaultUsers();
}

export async function authenticate(username, password) {
  const users = await ensureDefaultUsers();
  const user = users.find((u) => u.username.toLowerCase() === String(username || '').trim().toLowerCase());
  if (!user) return { ok: false, error: 'Invalid username or passcode.' };
  if (user.status === 'revoked') return { ok: false, error: 'Access revoked by Primary Administrator.' };
  const candidate = await sha256Hex(`${user.salt}:${password}`);
  if (candidate !== user.hash) return { ok: false, error: 'Invalid username or passcode.' };

  const session = {
    username: user.username,
    name: user.name,
    role: user.role,
    permissions: user.status === 'restricted' ? ['audit'] : (user.permissions || ROLES[user.role]?.permissions || []),
    status: user.status,
    logged_in_at: new Date().toISOString(),
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  recordAudit(session.username, session.role, 'auth', user.username, 'login', 'Signed into Operations Console');
  return { ok: true, session };
}

export function getSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}

export function logout() {
  const s = getSession();
  if (s) recordAudit(s.username, s.role, 'auth', s.username, 'logout', 'Signed out');
  sessionStorage.removeItem(SESSION_KEY);
}

export function hasPermission(session, perm) {
  if (!session || session.status === 'revoked') return false;
  if (session.role === 'primary_admin') return true;
  if (session.status === 'restricted') return perm === 'audit';
  return Array.isArray(session.permissions) && session.permissions.includes(perm);
}

export async function inviteUser(actorSession, { username, name, role, password }) {
  if (!actorSession || actorSession.role !== 'primary_admin') {
    throw new Error('Only the Primary Administrator can invite users.');
  }
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanUser || !/^[a-z0-9_.-]{3,24}$/.test(cleanUser)) {
    throw new Error('Username must be 3–24 characters (letters, numbers, _, ., -).');
  }
  if (!password || password.length < 6) {
    throw new Error('Temporary passcode must be at least 6 characters.');
  }
  const users = await ensureDefaultUsers();
  if (users.some((u) => u.username === cleanUser)) {
    throw new Error('An account with that username already exists.');
  }
  const salt = `pr-${Date.now().toString(36)}`;
  const roleDef = ROLES[role] || ROLES.facility_ops;
  const newUser = {
    id: cleanUser,
    username: cleanUser,
    name: String(name || cleanUser).trim(),
    role: role in ROLES ? role : 'facility_ops',
    permissions: [...roleDef.permissions],
    status: 'active',
    salt,
    hash: await sha256Hex(`${salt}:${password}`),
    created_at: new Date().toISOString(),
    invited_by: actorSession.username,
  };
  users.push(newUser);
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
  recordAudit(actorSession.username, actorSession.role, 'users', cleanUser, 'invite', `Invited ${newUser.name} as ${roleDef.label}`);
  return newUser;
}

export async function updateUserAccess(actorSession, targetUsername, { status, role, permissions }) {
  if (!actorSession || actorSession.role !== 'primary_admin') {
    throw new Error('Only the Primary Administrator can modify user access.');
  }
  const users = await ensureDefaultUsers();
  const idx = users.findIndex((u) => u.username === targetUsername);
  if (idx === -1) throw new Error('User not found.');
  if (users[idx].role === 'primary_admin' && status === 'revoked') {
    throw new Error('Primary Administrator access cannot be revoked.');
  }
  if (status) users[idx].status = status;
  if (role && ROLES[role]) {
    users[idx].role = role;
    users[idx].permissions = [...ROLES[role].permissions];
  }
  if (Array.isArray(permissions)) users[idx].permissions = permissions;
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
  recordAudit(actorSession.username, actorSession.role, 'users', targetUsername, 'access_change', `Status=${users[idx].status}, Role=${users[idx].role}`);
  return users[idx];
}

export async function changeUserPassword(actorSession, targetUsername, newPassword) {
  if (!actorSession) throw new Error('Not authenticated.');
  if (actorSession.role !== 'primary_admin' && actorSession.username !== targetUsername) {
    throw new Error('Permission denied.');
  }
  if (!newPassword || newPassword.length < 6) throw new Error('Passcode must be at least 6 characters.');
  const users = await ensureDefaultUsers();
  const idx = users.findIndex((u) => u.username === targetUsername);
  if (idx === -1) throw new Error('User not found.');
  users[idx].salt = `pr-${Date.now().toString(36)}`;
  users[idx].hash = await sha256Hex(`${users[idx].salt}:${newPassword}`);
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
  recordAudit(actorSession.username, actorSession.role, 'users', targetUsername, 'password_change', 'Updated passcode');
}

export function getAuditLog() {
  try { return JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]'); } catch { return []; }
}

export function recordAudit(actor, role, section, itemName, action, details = '') {
  const list = getAuditLog();
  list.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor,
    role,
    section,
    itemName,
    action,
    details,
  });
  localStorage.setItem(AUDIT_KEY, JSON.stringify(list.slice(0, 300)));
}
