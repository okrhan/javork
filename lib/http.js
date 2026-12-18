export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

export const fail = (status, message) => { throw new HttpError(status, message); };

const baseHeaders = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export function json(obj, status = 200, extra = {}) {
  const headers = new Headers(baseHeaders);
  for (const [k, v] of Object.entries(extra)) {
    if (Array.isArray(v)) v.forEach(x => headers.append(k, x));
    else headers.set(k, v);
  }
  return new Response(JSON.stringify(obj), { status, headers });
}

export async function readJson(request, limit = 6_000_000) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > limit) fail(413, 'Məlumat həcmi limiti keçildi');
  const raw = await request.text();
  if (Buffer.byteLength(raw) > limit) fail(413, 'Məlumat həcmi limiti keçildi');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { fail(400, 'Məlumat formatı yanlışdır'); }
}

export function cookies(request) {
  const out = {};
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
  try { return new URL(origin).host === host; } catch { return false; }
}

export function clientIp(request) {
  return (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'local';
}

// Validation helpers
export const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
export function reqStr(v, label, max = 200) {
  const s = str(v, max);
  if (!s) fail(400, label + ' tələb olunur');
  return s;
}
export function money(v, label = 'Məbləğ') {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e10) fail(400, label + ' yanlışdır');
  return Math.round(n * 100) / 100;
}
export function int(v, label = 'Miqdar', min = 0) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > 1e9) fail(400, label + ' yanlışdır');
  return n;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(v, label = 'ID') {
  if (typeof v !== 'string' || !UUID.test(v)) fail(400, label + ' yanlışdır');
  return v.toLowerCase();
}
export const isUuid = v => typeof v === 'string' && UUID.test(v);
export const cents = v => Math.round(Number(v || 0) * 100);
export const fromCents = c => Math.round(c) / 100;
