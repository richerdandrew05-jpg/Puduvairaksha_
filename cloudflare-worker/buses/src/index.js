/* Live shuttle bus positions. The sender posts them, visitors read them.
 * No vehicle number is ever accepted or stored: a bus is only a position and a time. */
import { DurableObject } from 'cloudflare:workers';

const MAX_AGE_MS = 15 * 60 * 1000;
const CACHE_SECONDS = 15;
// Shuttle area only. Buses at the depot or on other duty outside it are not published.
const AREA = { south: 11.905, north: 11.965, west: 79.805, east: 79.842 };

const reply = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});

// Cloudflare holds only the SHA-256 of each key, separated by commas. The keys stay on the sender's computer.
async function rightKey(given, sha256) {
  if (!sha256) return false;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(given));
  const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return sha256.split(',').includes(hex);
}

/* Keeps only usable positions, with only the fields that visitors may see. */
export function cleanBuses(list, now) {
  return list.slice(0, 60).flatMap((b) => {
    const lat = b?.lat;
    const lon = b?.lon;
    const at = Date.parse(b?.at);
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(at)) return [];
    if (lat < AREA.south || lat > AREA.north || lon < AREA.west || lon > AREA.east) return [];
    if (at > now + 2 * 60 * 1000 || now - at > MAX_AGE_MS) return [];
    return [{ lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), at: new Date(at).toISOString(), moving: b.moving === true }];
  });
}

export class BusBoard extends DurableObject {
  async save(buses) { await this.ctx.storage.put('buses', buses); }
  async read() { return (await this.ctx.storage.get('buses')) || []; }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/buses') return reply({ ok: false }, 404);
    const now = Date.now();
    const ended = now >= Date.parse(env.ENDS_AT);
    const board = () => env.BOARD.get(env.BOARD.idFromName('shuttles'));

    if (request.method === 'POST') {
      const text = await request.text();
      let body;
      try { body = text.length > 20000 ? null : JSON.parse(text); } catch { body = null; }
      // A sender that runs in a browser tab cannot set the header, so it puts the key in the body.
      const key = (request.headers.get('Authorization') || '').replace(/^Bearer /, '') || String(body?.key || '');
      if (!(await rightKey(key, env.SENDER_KEY_SHA256))) return reply({ ok: false, error: 'Wrong key.' }, 401);
      if (ended) return reply({ ok: false, error: 'Bus tracking has ended.' }, 410);
      if (!Array.isArray(body?.buses)) return reply({ ok: false, error: 'Send a list of buses.' }, 400);
      const buses = cleanBuses(body.buses, now);
      await board().save(buses);
      return reply({ ok: true, shown: buses.length });
    }
    if (request.method !== 'GET') return reply({ ok: false }, 405);
    if (ended) return reply({ ok: true, ended: true, buses: [] });

    const cacheKey = new Request(`${url.origin}/api/buses`);
    const cached = await caches.default.match(cacheKey);
    let buses;
    if (cached) buses = await cached.json();
    else {
      buses = await board().read();
      ctx.waitUntil(caches.default.put(cacheKey, reply(buses, 200, { 'Cache-Control': `public, max-age=${CACHE_SECONDS}` })));
    }
    return reply({ ok: true, buses: buses.filter((b) => now - Date.parse(b.at) <= MAX_AGE_MS) });
  },
};
