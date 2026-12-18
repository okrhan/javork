import { q, one, tx } from '../db.js';
import { json, readJson, fail, str, reqStr, clientIp, isUuid } from '../http.js';
import { hashPassword, verifyPassword, checkPassword, createSession, destroySession, context, rateLimit, sha, id, newToken } from '../auth.js';
import { SECTORS } from '../constants.js';
import { seedDemo, cleanupDemos } from '../demo.js';

const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;

async function register({ request }) {
  const b = await readJson(request, 20_000);
  await rateLimit('register:' + clientIp(request), 10, 3600);
  const email = str(b.email, 200).toLowerCase();
  if (!emailOk(email)) fail(400, 'Email yanlışdır');
  const name = reqStr(b.name, 'Ad', 120);
  const company = reqStr(b.company, 'Biznes adı', 120);
  const storeName = str(b.storeName, 120) || 'Mağaza 1';
  const sector = SECTORS.includes(b.sector) ? b.sector : SECTORS[0];
  const hash = await hashPassword(checkPassword(b.password));
  const ids = { user: id(), org: id(), store: id() };
  await tx(async run => {
    if (await run.one('SELECT 1 FROM users WHERE lower(email)=$1', [email])) fail(409, 'Bu email ilə hesab artıq var. Giriş edin');
    await run('INSERT INTO users (id,email,name,password_hash) VALUES ($1,$2,$3,$4)', [ids.user, email, name, hash]);
    await run('INSERT INTO orgs (id,name,sector) VALUES ($1,$2,$3)', [ids.org, company, sector]);
    await run("INSERT INTO memberships (org_id,user_id,role) VALUES ($1,$2,'owner')", [ids.org, ids.user]);
    await run('INSERT INTO stores (id,org_id,name,brand) VALUES ($1,$2,$3,$4)', [ids.store, ids.org, storeName, company]);
  });
  const cookie = await createSession(request, ids.user, ids.org);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

async function login({ request }) {
  const b = await readJson(request, 10_000);
  const email = str(b.email, 200).toLowerCase();
  await rateLimit('login:' + clientIp(request) + ':' + email, 10, 900);
  const user = await one('SELECT * FROM users WHERE lower(email)=$1 AND NOT is_demo', [email]);
  const ok = user && await verifyPassword(String(b.password || ''), user.password_hash);
  if (!ok) fail(401, 'Email və ya şifrə yanlışdır');
  const m = await one('SELECT org_id FROM memberships WHERE user_id=$1 AND active ORDER BY (role=\'owner\') DESC, created_at LIMIT 1', [user.id]);
  if (!m) fail(403, 'Hesabınız heç bir iş məkanına bağlı deyil və ya deaktiv edilib');
  const cookie = await createSession(request, user.id, m.org_id);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

async function logout({ request }) {
  const cookie = await destroySession(request);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

async function switchOrg({ request, ctx }) {
  const b = await readJson(request, 2000);
  if (!isUuid(b.orgId)) fail(400, 'İş məkanı yanlışdır');
  const m = await one('SELECT 1 FROM memberships WHERE user_id=$1 AND org_id=$2 AND active', [ctx.user.id, b.orgId]);
  if (!m) fail(403, 'Bu iş məkanına giriş yoxdur');
  await q('UPDATE sessions SET org_id=$1 WHERE token_hash=$2', [b.orgId, ctx.tokenHash]);
  return json({ ok: true });
}

async function inviteInfo({ params }) {
  const inv = await one(`SELECT i.email, i.role, o.name AS org_name, (SELECT 1 FROM users u WHERE lower(u.email)=lower(i.email)) AS existing
    FROM invites i JOIN orgs o ON o.id=i.org_id WHERE i.token_hash=$1 AND i.used_at IS NULL AND i.expires_at > now()`, [sha(params.token)]);
  if (!inv) fail(404, 'Dəvət etibarsızdır və ya müddəti bitib');
  return json({ email: inv.email, role: inv.role, orgName: inv.org_name, existing: !!inv.existing });
}

async function acceptInvite({ request }) {
  const b = await readJson(request, 10_000);
  await rateLimit('invite:' + clientIp(request), 20, 3600);
  const result = await tx(async run => {
    const inv = await run.one('SELECT * FROM invites WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now() FOR UPDATE', [sha(String(b.token || ''))]);
    if (!inv) fail(404, 'Dəvət etibarsızdır və ya müddəti bitib');
    let user = await run.one('SELECT * FROM users WHERE lower(email)=lower($1)', [inv.email]);
    if (user) {
      if (!await verifyPassword(String(b.password || ''), user.password_hash)) fail(401, 'Bu email üçün mövcud şifrəni daxil edin');
    } else {
      const name = reqStr(b.name, 'Ad', 120);
      user = { id: id() };
      await run('INSERT INTO users (id,email,name,password_hash) VALUES ($1,$2,$3,$4)', [user.id, inv.email.toLowerCase(), name, await hashPassword(checkPassword(b.password))]);
    }
    await run(`INSERT INTO memberships (org_id,user_id,role,store_ids) VALUES ($1,$2,$3,$4)
      ON CONFLICT (org_id,user_id) DO UPDATE SET role=EXCLUDED.role, store_ids=EXCLUDED.store_ids, active=true`, [inv.org_id, user.id, inv.role, inv.store_ids]);
    await run('UPDATE invites SET used_at=now() WHERE id=$1', [inv.id]);
    return { userId: user.id, orgId: inv.org_id };
  });
  const cookie = await createSession(request, result.userId, result.orgId);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

async function demo({ request }) {
  const existing = await context(request);
  if (existing?.org.is_demo) return json({ ok: true });
  await rateLimit('demo:' + clientIp(request), 8, 3600);
  await cleanupDemos();
  const { userId, orgId } = await seedDemo();
  const cookie = await createSession(request, userId, orgId, 1);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

async function me({ ctx }) {
  return json({ user: ctx.user, role: ctx.role, org: { id: ctx.org.id, name: ctx.org.name, demo: ctx.org.is_demo } });
}

export { newToken };
export default [
  ['POST', '/api/auth/register', register, { public: true }],
  ['POST', '/api/auth/login', login, { public: true }],
  ['POST', '/api/auth/logout', logout, { public: true }],
  ['POST', '/api/auth/switch', switchOrg],
  ['GET', '/api/auth/me', me],
  ['GET', '/api/invite/:token', inviteInfo, { public: true }],
  ['POST', '/api/invite/accept', acceptInvite, { public: true }],
  ['POST', '/api/demo', demo, { public: true }],
];
