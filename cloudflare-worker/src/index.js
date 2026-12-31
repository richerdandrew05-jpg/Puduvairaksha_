/* puduvairaksha-api: live parking data in Cloudflare D1. Endpoints are listed in ../README.md */
import { ApiError, json, readJson } from './http.js';
import { createUser, getSession, listAudit, listUsers, login, logout, requireOrigin, requirePermission, updateUser } from './auth.js';
import { createLot, deleteLot, getPhoto, getPublic, listAdmin, listPublic, saveStreets, updateLot } from './parking.js';
import { createAlert, deleteAlert, getMissingPhoto, listAlerts, updateAlert } from './missing.js';

// Public parking data may be read from any site. Admin responses never carry CORS headers.
const PUBLIC = { 'Access-Control-Allow-Origin': '*' };

async function publicRoute(request, env, path) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...PUBLIC, 'Access-Control-Allow-Methods': 'GET' } });
  if (request.method !== 'GET') throw new ApiError(405, 'method_not_allowed', 'Method not allowed.');
  if (path === '/api/health') {
    try {
      await env.DB.prepare('SELECT id FROM parking_lots LIMIT 1').first();
      return json({ ok: true, service: 'puduvairaksha-api', database: 'connected', time: new Date().toISOString() }, 200, PUBLIC);
    } catch (error) {
      console.error('health', error);
      return json({ ok: false, service: 'puduvairaksha-api', database: 'unavailable', time: new Date().toISOString() }, 503, PUBLIC);
    }
  }
  if (path === '/api/parking') return json(await listPublic(env), 200, PUBLIC);
  const lot = path.match(/^\/api\/parking\/([^/]+)$/);
  if (lot) return json(await getPublic(env, lot[1]), 200, PUBLIC);
  const photo = path.match(/^\/api\/photos\/([a-f0-9]{32})$/);
  if (photo) return getPhoto(env, photo[1]);
  const missingPhoto = path.match(/^\/api\/photos\/missing-([a-f0-9]{32})$/);
  if (missingPhoto) return getMissingPhoto(env, missingPhoto[1]);
  throw new ApiError(404, 'not_found', 'Not found.');
}

async function adminRoute(request, env, url) {
  const { method } = request;
  const path = url.pathname.slice('/api/admin'.length);
  if (method !== 'GET') requireOrigin(request, env);

  if (method === 'POST' && path === '/login') {
    const { session, cookie } = await login(request, env, await readJson(request));
    return json({ ok: true, session }, 200, { 'Set-Cookie': cookie });
  }
  if (method === 'POST' && path === '/logout') return json({ ok: true }, 200, { 'Set-Cookie': await logout(request, env) });
  if (method === 'GET' && path === '/session') {
    const session = await getSession(request, env);
    return session ? json({ ok: true, session }) : json({ ok: false, code: 'sign_in_required', error: 'Not signed in.' }, 401);
  }
  if (method === 'GET' && path === '/audit') return json({ ok: true, audit: await listAudit(env, await requirePermission(request, env, 'audit')) });

  if (path === '/parking' && method === 'GET') {
    await requirePermission(request, env, 'parking');
    return json(await listAdmin(env));
  }
  if (path === '/parking' && method === 'POST') {
    const actor = await requirePermission(request, env, 'parking');
    return json(await createLot(env, actor, await readJson(request)), 201);
  }
  if (path === '/two-wheeler-streets' && method === 'PUT') {
    const actor = await requirePermission(request, env, 'parking');
    return json(await saveStreets(env, actor, await readJson(request)));
  }
  const lot = path.match(/^\/parking\/([^/]+)$/);
  if (lot && method === 'PUT') {
    const actor = await requirePermission(request, env, 'parking');
    return json(await updateLot(env, actor, lot[1], await readJson(request)));
  }
  if (lot && method === 'DELETE') {
    const actor = await requirePermission(request, env, 'parking');
    if (actor.role !== 'primary_admin') throw new ApiError(403, 'not_permitted', 'Only the Primary Administrator can delete a parking lot. You can disable it instead.');
    return json(await deleteLot(env, actor, lot[1], url.searchParams.get('version')));
  }

  if (path === '/missing' && method === 'GET') {
    await requirePermission(request, env, 'announcements');
    return json(await listAlerts(env));
  }
  if (path === '/missing' && method === 'POST') {
    const actor = await requirePermission(request, env, 'announcements');
    return json(await createAlert(env, actor, await readJson(request)), 201);
  }
  const missing = path.match(/^\/missing\/([^/]+)$/);
  if (missing && method === 'PUT') {
    const actor = await requirePermission(request, env, 'announcements');
    return json(await updateAlert(env, actor, missing[1], await readJson(request)));
  }
  if (missing && method === 'DELETE') {
    const actor = await requirePermission(request, env, 'announcements');
    return json(await deleteAlert(env, actor, missing[1], url.searchParams.get('reason')));
  }

  if (path === '/users' && method === 'GET') {
    await requirePermission(request, env, 'users');
    return json({ ok: true, users: await listUsers(env) });
  }
  if (path === '/users' && method === 'POST') {
    const actor = await requirePermission(request, env, 'users');
    await createUser(env, actor, await readJson(request));
    return json({ ok: true }, 201);
  }
  const user = path.match(/^\/users\/([a-z0-9_.-]{3,24})$/);
  if (user && method === 'PUT') {
    const actor = await requirePermission(request, env, 'users');
    await updateUser(env, actor, user[1], await readJson(request));
    return json({ ok: true });
  }
  throw new ApiError(404, 'not_found', 'Not found.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const admin = url.pathname.startsWith('/api/admin/');
    try {
      return admin ? await adminRoute(request, env, url) : await publicRoute(request, env, url.pathname);
    } catch (error) {
      const headers = admin ? {} : PUBLIC;
      if (error instanceof ApiError) return json({ ok: false, code: error.code, error: error.message, ...error.extra }, error.status, headers);
      console.error(request.method, url.pathname, error);
      return json({ ok: false, code: 'server_error', error: 'The parking database could not complete the request. Nothing was confirmed as saved.' }, 500, headers);
    }
  },
};
