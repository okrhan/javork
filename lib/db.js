import pg from 'pg';
import { SCHEMA } from './schema.js';

// numeric -> JS number, bigint count -> number
pg.types.setTypeParser(1700, v => (v === null ? null : Number(v)));
pg.types.setTypeParser(20, v => (v === null ? null : Number(v)));

let pool;
let ready;

export function connectionString() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || '';
}

function makePool() {
  const raw = connectionString();
  if (!raw) return null;
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  // Managed providers (Neon, Supabase) need TLS; strip sslmode so pg uses our ssl object.
  url.searchParams.delete('sslmode');
  url.searchParams.delete('channel_binding');
  return new pg.Pool({
    connectionString: url.toString(),
    ssl: local ? false : { rejectUnauthorized: false },
    max: Number(process.env.DB_POOL_MAX || 4),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
}

export function hasDb() {
  return !!connectionString();
}

async function migrate(p) {
  const c = await p.connect();
  try {
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query(SCHEMA);
  } finally {
    try { await c.query('SELECT pg_advisory_unlock(727001)'); } catch {}
    c.release();
  }
}

export async function db() {
  if (!pool) pool = makePool();
  if (!pool) throw Object.assign(new Error('DATABASE_URL təyin edilməyib'), { status: 503, expose: true });
  if (!ready) ready = migrate(pool).catch(e => { ready = null; throw e; });
  await ready;
  return pool;
}

export async function q(text, params = []) {
  const p = await db();
  const r = await p.query(text, params);
  return r.rows;
}

export async function one(text, params = []) {
  return (await q(text, params))[0] || null;
}

// Interactive transaction. fn receives a query function bound to one client.
export async function tx(fn) {
  const p = await db();
  const c = await p.connect();
  try {
    await c.query('BEGIN');
    const run = async (text, params = []) => (await c.query(text, params)).rows;
    run.one = async (text, params = []) => (await c.query(text, params)).rows[0] || null;
    const result = await fn(run);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    c.release();
  }
}

export async function closeDb() {
  if (pool) await pool.end();
  pool = null;
  ready = null;
}
