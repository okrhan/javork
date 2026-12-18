import { randomBytes, scrypt as _scrypt, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { q, one } from './db.js';
import { cookies, fail } from './http.js';

const scrypt = promisify(_scrypt);
export const SESSION_COOKIE = 'jv_session';
const SESSION_DAYS = 30;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$' + salt.toString('base64') + '$' + key.toString('base64');
}

export async function verifyPassword(password, stored) {
  const [alg, s, k] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const expected = Buffer.from(k, 'base64');
  const key = await scrypt(password, Buffer.from(s, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(key, expected);
}

export function checkPassword(p) {
  if (typeof p !== 'string' || p.length < 8) fail(400, 'Şifrə ən azı 8 simvol olmalıdır');
  if (p.length > 200) fail(400, 'Şifrə çox uzundur');
  return p;
}

export const sha = v => createHash('sha256').update(v).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export function sessionCookie(request, token, maxAge = SESSION_DAYS * 86400) {
  const secure = new URL(request.url).protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` + (secure ? '; Secure' : '');
}

export async function createSession(request, userId, orgId, days = SESSION_DAYS) {
  const token = newToken();
  await q('INSERT INTO sessions (token_hash, user_id, org_id, expires_at) VALUES ($1,$2,$3, now() + ($4 || \' days\')::interval)', [sha(token), userId, orgId, String(days)]);
  return sessionCookie(request, token, days * 86400);
}

export async function destroySession(request) {
  const token = cookies(request)[SESSION_COOKIE];
  if (token) await q('DELETE FROM sessions WHERE token_hash=$1', [sha(token)]);
  return sessionCookie(request, '', 0);
}

export async function context(request) {
  const token = cookies(request)[SESSION_COOKIE];
  if (!token || token.length > 100) return null;
  const row = await one(`
    SELECT u.id AS user_id, u.email, u.name AS user_name, o.*, m.role, m.store_ids, s.token_hash
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    JOIN orgs o ON o.id = s.org_id
    JOIN memberships m ON m.org_id = s.org_id AND m.user_id = s.user_id AND m.active
    WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha(token)]);
  if (!row) return null;
  const { user_id, email, user_name, role, store_ids, token_hash, ...org } = row;
  const stores = await q('SELECT id, name, brand, address FROM stores WHERE org_id=$1 ORDER BY created_at, name', [org.id]);
  const allowed = role === 'owner' || !store_ids ? stores : stores.filter(s => store_ids.includes(s.id));
  return {
    user: { id: user_id, email, name: user_name },
    org, role, storeIds: store_ids, tokenHash: token_hash,
    stores: allowed,
    allStores: stores,
    allowedIds: allowed.map(s => s.id),
  };
}

export function requireRole(ctx, ...roles) {
  if (!roles.includes(ctx.role)) fail(403, 'Bu əməliyyat üçün icazəniz yoxdur');
}

export function requireStore(ctx, storeId) {
  if (!ctx.allowedIds.includes(storeId)) fail(403, 'Bu mağazaya giriş icazəniz yoxdur');
  return storeId;
}

// Fixed-window rate limiter stored in Postgres (works across serverless instances).
export async function rateLimit(key, max, windowSec) {
  const row = await one(`
    INSERT INTO rate_limits (key, count, window_start) VALUES ($1, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.window_start < now() - ($2 || ' seconds')::interval THEN 1 ELSE rate_limits.count + 1 END,
      window_start = CASE WHEN rate_limits.window_start < now() - ($2 || ' seconds')::interval THEN now() ELSE rate_limits.window_start END
    RETURNING count`, [sha(key), String(windowSec)]);
  if (row.count > max) fail(429, 'Çox sayda cəhd. Bir az sonra yenidən yoxlayın');
}

export const id = () => randomUUID();
