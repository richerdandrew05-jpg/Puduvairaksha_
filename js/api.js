/* Small shared HTML escaping helper for the static GitHub Pages edition. */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ---- Parking API (Cloudflare Worker + D1) ----
 * On the official website the API answers on the same address, which keeps the admin cookie first-party.
 * Copies of the site elsewhere (previews, GitHub Pages) read public data from the Worker's own address. */
const API_WORKER = 'https://puduvairaksha-api.richerdandrew05.workers.dev';
const SAME_ORIGIN_HOSTS = ['puduvairaksha.in', 'localhost', '127.0.0.1'];
const API_BASE = SAME_ORIGIN_HOSTS.includes(location.hostname) ? location.origin : API_WORKER;

/* Uploaded photos are stored as "api/photos/…". Other addresses are returned unchanged. */
export function apiAsset(path) {
  return String(path || '').startsWith('api/photos/') ? `${API_BASE}/${path}` : path;
}

export async function apiRequest(path, { method = 'GET', body } = {}) {
  const url = new URL(path, API_BASE);
  // A unique address keeps an older saved service worker from answering with a stored copy.
  if (method === 'GET') url.searchParams.set('_', Date.now());
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), method === 'GET' ? 10000 : 30000);
  let res;
  let data;
  try {
    res = await fetch(url, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      signal: stop.signal,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    data = await res.json();
  } catch {
    const err = new Error(res ? 'The parking service gave an unexpected answer.' : 'Could not reach the parking service. Check your connection and try again.');
    err.status = 0;
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || !data?.ok) {
    const err = new Error(data?.error || 'The parking service gave an unexpected answer.');
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}
