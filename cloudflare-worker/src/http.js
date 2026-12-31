/* Response helpers and the error type that is safe to show to callers. */
export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

const MAX_BODY = 4 * 1024 * 1024;

export async function readJson(request) {
  if (!(request.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'json_required', 'Send the request as application/json.');
  }
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) throw new ApiError(413, 'too_large', 'The request is too large.');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new ApiError(413, 'too_large', 'The request is too large.');
  let body;
  try { body = JSON.parse(text); } catch { throw new ApiError(400, 'invalid_json', 'The request is not valid JSON.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'invalid_json', 'Send a JSON object.');
  return body;
}
