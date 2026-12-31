/* Puduvai Raksha — Role-Based Admin Authentication & Activity Audit Log
 * - Sign-in, sessions, roles and accounts are checked by the API Worker on every request.
 * - The session is an HttpOnly cookie, so scripts on the page can never read it.
 * - The Primary Administrator can invite additional users, grant, restrict, or revoke access.
 * - What is kept here only decides which tabs to show.
 */
import { apiRequest } from './api.js';

const AUDIT_KEY = 'pr_admin_audit_v1';
let session = null;

// Accounts and sessions from the earlier browser-only sign-in are no longer used.
try {
  localStorage.removeItem('pr_admin_users_v1');
  sessionStorage.removeItem('pr_admin_session_v1');
} catch { /* storage blocked */ }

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

/* Asks the server who is signed in. Returns null when nobody is. */
export async function loadSession() {
  try {
    session = (await apiRequest('/api/admin/session')).session;
  } catch {
    session = null;
  }
  return session;
}

export async function authenticate(username, password) {
  try {
    session = (await apiRequest('/api/admin/login', { method: 'POST', body: { username, password } })).session;
    return { ok: true, session };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function getSession() {
  return session;
}

export async function logout() {
  await apiRequest('/api/admin/logout', { method: 'POST' });
  session = null;
}

export function hasPermission(session, perm) {
  if (!session || session.status === 'revoked') return false;
  if (session.role === 'primary_admin') return true;
  if (session.status === 'restricted') return perm === 'audit';
  return Array.isArray(session.permissions) && session.permissions.includes(perm);
}

export async function getUsers() {
  return (await apiRequest('/api/admin/users')).users;
}

export async function inviteUser({ username, name, role, password }) {
  await apiRequest('/api/admin/users', { method: 'POST', body: { username, name, role, password } });
}

export async function updateUserAccess(username, changes) {
  await apiRequest(`/api/admin/users/${encodeURIComponent(username)}`, { method: 'PUT', body: changes });
}

/* Parking, sign-in and account history from the database. */
export async function getServerAudit() {
  return (await apiRequest('/api/admin/audit')).audit;
}

/* History of the sections that are still saved in this browser only. */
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
