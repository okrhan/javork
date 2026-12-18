import { q, one, tx } from '../db.js';
import { json, readJson, fail, str, reqStr, money, int, uuid, isUuid } from '../http.js';
import { requireRole, requireStore, sha, newToken, id } from '../auth.js';
import { SECTORS, CATALOG } from '../constants.js';

export const productOut = p => ({
  id: p.id, store: p.store_id, name: p.name, sector: p.sector, cat: p.cat, brand: p.brand, sku: p.sku,
  barcode: p.barcode, oem: p.oem, fit: p.fit, bin: p.bin, cost: p.cost, price: p.price, stock: p.stock, minStock: p.min_stock,
});

export const normCode = v => String(v ?? '').normalize('NFKD').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function bootstrap({ ctx }) {
  const o = ctx.org;
  const [products, customers, suppliers, parts, mappings, orgs] = await Promise.all([
    q('SELECT * FROM products WHERE org_id=$1 AND store_id = ANY($2) AND NOT archived ORDER BY name', [o.id, ctx.allowedIds]),
    q(`SELECT c.id, c.name, c.phone, c.note, COALESCE(SUM(l.amount),0) AS balance FROM customers c
       LEFT JOIN customer_ledger l ON l.customer_id=c.id WHERE c.org_id=$1 GROUP BY c.id ORDER BY c.name`, [o.id]),
    ctx.role === 'cashier' ? [] : q(`SELECT s.id, s.name, s.phone, s.note, COALESCE(SUM(l.amount),0) AS balance FROM suppliers s
       LEFT JOIN supplier_ledger l ON l.supplier_id=s.id WHERE s.org_id=$1 GROUP BY s.id ORDER BY s.name`, [o.id]),
    q('SELECT data FROM catalog_parts WHERE org_id=$1', [o.id]),
    ctx.role === 'cashier' ? [] : q('SELECT signature, mapping FROM import_mappings WHERE org_id=$1 ORDER BY updated_at DESC LIMIT 25', [o.id]),
    q(`SELECT o.id, o.name, m.role FROM memberships m JOIN orgs o ON o.id=m.org_id WHERE m.user_id=$1 AND m.active ORDER BY o.name`, [ctx.user.id]),
  ]);
  return json({
    user: ctx.user,
    role: ctx.role,
    org: {
      id: o.id, name: o.name, sector: o.sector, legalName: o.legal_name, voen: o.voen, address: o.address, phone: o.phone,
      receiptNote: o.receipt_note, lowStockDefault: o.low_stock_default, tz: o.tz, demo: o.is_demo,
    },
    orgs,
    stores: ctx.stores,
    products: products.map(productOut),
    customers, suppliers,
    customParts: parts.map(r => r.data),
    importMappings: mappings,
  });
}

// ---------- Settings, stores ----------
async function saveSettings({ request, ctx }) {
  requireRole(ctx, 'owner');
  const b = await readJson(request, 20_000);
  const sector = SECTORS.includes(b.sector) ? b.sector : ctx.org.sector;
  const low = int(b.lowStockDefault ?? ctx.org.low_stock_default, 'Az qalıq həddi');
  await q(`UPDATE orgs SET name=$2, sector=$3, legal_name=$4, voen=$5, address=$6, phone=$7, receipt_note=$8, low_stock_default=$9 WHERE id=$1`,
    [ctx.org.id, reqStr(b.name ?? ctx.org.name, 'Biznes adı', 120), sector, str(b.legalName, 200), str(b.voen, 40), str(b.address, 300), str(b.phone, 60), str(b.receiptNote, 300), low]);
  return json({ ok: true });
}

async function setSector({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 2000);
  if (!SECTORS.includes(b.sector)) fail(400, 'Biznes sahəsi yanlışdır');
  await q('UPDATE orgs SET sector=$2 WHERE id=$1', [ctx.org.id, b.sector]);
  return json({ ok: true });
}

async function createStore({ request, ctx }) {
  requireRole(ctx, 'owner');
  const b = await readJson(request, 5000);
  const s = { id: id(), name: reqStr(b.name, 'Mağaza adı', 120), brand: reqStr(b.brand, 'Şəbəkə brendi', 120), address: str(b.address, 300) };
  const count = await one('SELECT count(*)::int AS n FROM stores WHERE org_id=$1', [ctx.org.id]);
  if (count.n >= 200) fail(400, 'Mağaza limiti');
  await q('INSERT INTO stores (id,org_id,name,brand,address) VALUES ($1,$2,$3,$4,$5)', [s.id, ctx.org.id, s.name, s.brand, s.address]);
  return json({ store: s });
}

async function updateStore({ request, ctx, params }) {
  requireRole(ctx, 'owner');
  const b = await readJson(request, 5000);
  const rows = await q('UPDATE stores SET name=$3, brand=$4, address=$5 WHERE id=$1 AND org_id=$2 RETURNING id,name,brand,address',
    [uuid(params.id), ctx.org.id, reqStr(b.name, 'Mağaza adı', 120), reqStr(b.brand, 'Şəbəkə brendi', 120), str(b.address, 300)]);
  if (!rows.length) fail(404, 'Mağaza tapılmadı');
  return json({ store: rows[0] });
}

// ---------- Products ----------
function productInput(b, ctx) {
  const sector = SECTORS.includes(b.sector) ? b.sector : ctx.org.sector;
  const auto = sector === 'Avtomobil ehtiyat hissələri';
  const minStock = b.minStock === '' || b.minStock === null || b.minStock === undefined ? null : int(b.minStock, 'Minimum qalıq');
  return {
    name: reqStr(b.name, 'Məhsul adı', 200), sector, cat: str(b.cat, 80) || (CATALOG[sector] || ['Digər'])[0],
    brand: str(b.brand, 120), sku: str(b.sku, 120), barcode: str(b.barcode, 60),
    oem: auto ? str(b.oem, 1000) : '', fit: auto ? str(b.fit, 500) : '', bin: str(b.bin, 60),
    cost: money(b.cost, 'Alış qiyməti'), price: money(b.price, 'Satış qiyməti'), stock: int(b.stock ?? 0, 'Qalıq'), minStock,
  };
}

async function assertUniqueCodes(run, orgId, storeId, p, exceptId) {
  if (!p.sku && !p.barcode) return;
  const dup = await run.one(`SELECT id FROM products WHERE org_id=$1 AND store_id=$2 AND NOT archived AND id <> COALESCE($5::uuid, '00000000-0000-0000-0000-000000000000')
    AND (($3 <> '' AND lower(sku)=lower($3)) OR ($4 <> '' AND barcode=$4)) LIMIT 1`, [orgId, storeId, p.sku, p.barcode, exceptId || null]);
  if (dup) fail(409, 'Bu mağazada eyni SKU və ya barkodlu məhsul artıq var');
}

export async function logMove(run, ctx, p, delta, type, note = '') {
  await run('INSERT INTO moves (id,org_id,store_id,product_id,user_id,name,type,delta,stock_after,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [id(), ctx.org.id, p.store_id, p.id, ctx.user.id, p.name, type, delta, p.stock, note]);
}

async function createProduct({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 20_000);
  const storeId = requireStore(ctx, uuid(b.store, 'Mağaza'));
  const p = productInput(b, ctx);
  const row = await tx(async run => {
    await assertUniqueCodes(run, ctx.org.id, storeId, p);
    const r = await run.one(`INSERT INTO products (id,org_id,store_id,name,sector,cat,brand,sku,barcode,oem,fit,bin,cost,price,stock,min_stock)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [id(), ctx.org.id, storeId, p.name, p.sector, p.cat, p.brand, p.sku, p.barcode, p.oem, p.fit, p.bin, p.cost, p.price, p.stock, p.minStock]);
    if (r.stock) await logMove(run, ctx, r, r.stock, 'İlkin qalıq');
    return r;
  });
  return json({ product: productOut(row) });
}

async function updateProduct({ request, ctx, params }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 20_000);
  const p = productInput(b, ctx);
  const row = await tx(async run => {
    const old = await run.one('SELECT * FROM products WHERE id=$1 AND org_id=$2 AND NOT archived FOR UPDATE', [uuid(params.id), ctx.org.id]);
    if (!old) fail(404, 'Məhsul tapılmadı');
    requireStore(ctx, old.store_id);
    await assertUniqueCodes(run, ctx.org.id, old.store_id, p, old.id);
    const r = await run.one(`UPDATE products SET name=$2,sector=$3,cat=$4,brand=$5,sku=$6,barcode=$7,oem=$8,fit=$9,bin=$10,cost=$11,price=$12,stock=$13,min_stock=$14,updated_at=now()
      WHERE id=$1 RETURNING *`, [old.id, p.name, p.sector, p.cat, p.brand, p.sku, p.barcode, p.oem, p.fit, p.bin, p.cost, p.price, p.stock, p.minStock]);
    if (r.stock !== old.stock) await logMove(run, ctx, r, r.stock - old.stock, 'Qalıq düzəlişi');
    return r;
  });
  return json({ product: productOut(row) });
}

async function archiveProduct({ ctx, params }) {
  requireRole(ctx, 'owner', 'manager');
  const rows = await q('UPDATE products SET archived=true, updated_at=now() WHERE id=$1 AND org_id=$2 AND store_id = ANY($3) RETURNING id', [uuid(params.id), ctx.org.id, ctx.allowedIds]);
  if (!rows.length) fail(404, 'Məhsul tapılmadı');
  return json({ ok: true });
}

// ---------- Catalog ----------
async function saveCatalog({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 8_000_000);
  if (!Array.isArray(b.parts) || b.parts.length > 50000) fail(400, 'Kataloq məlumatı yanlışdır');
  const parts = [];
  for (const raw of b.parts) {
    const p = { name: str(raw.name, 200), sku: str(raw.sku, 120), brand: str(raw.brand, 120), barcode: str(raw.barcode, 60), oem: str(raw.oem, 1000), fit: str(raw.fit, 500), cat: str(raw.cat, 80) || 'Digər', source: '' };
    if (!p.name || !p.sku || !p.brand) continue;
    const key = normCode(p.brand) + '|' + normCode(p.sku);
    p.id = 'supplier-' + key;
    parts.push({ key, data: p });
  }
  for (let i = 0; i < parts.length; i += 2000) {
    const chunk = parts.slice(i, i + 2000);
    await q(`INSERT INTO catalog_parts (org_id,key,data) SELECT $1, x.key, x.data FROM jsonb_to_recordset($2::jsonb) AS x(key text, data jsonb)
      ON CONFLICT (org_id,key) DO UPDATE SET data=EXCLUDED.data`, [ctx.org.id, JSON.stringify(chunk)]);
  }
  return json({ saved: parts.length, parts: parts.map(p => p.data) });
}

// ---------- Team ----------
async function team({ ctx }) {
  requireRole(ctx, 'owner');
  const [members, invites] = await Promise.all([
    q(`SELECT u.id, u.name, u.email, m.role, m.store_ids, m.active FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY (m.role='owner') DESC, u.name`, [ctx.org.id]),
    q(`SELECT id, email, role, store_ids, expires_at FROM invites WHERE org_id=$1 AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC`, [ctx.org.id]),
  ]);
  return json({ members, invites });
}

function storeIdsInput(ctx, v) {
  if (v === null || v === undefined || (Array.isArray(v) && !v.length)) return null;
  if (!Array.isArray(v)) fail(400, 'Mağaza seçimi yanlışdır');
  const ids = [...new Set(v.map(x => uuid(x, 'Mağaza')))];
  if (ids.some(x => !ctx.allStores.some(s => s.id === x))) fail(400, 'Mağaza tapılmadı');
  return ids;
}

async function createInvite({ request, ctx, url }) {
  requireRole(ctx, 'owner');
  if (ctx.org.is_demo) fail(400, 'Demo iş məkanında dəvət göndərilmir');
  const b = await readJson(request, 5000);
  const email = str(b.email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Email yanlışdır');
  const role = ['manager', 'cashier'].includes(b.role) ? b.role : fail(400, 'Rol yanlışdır');
  const storeIds = storeIdsInput(ctx, b.storeIds);
  const existing = await one('SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND lower(u.email)=$2 AND m.active', [ctx.org.id, email]);
  if (existing) fail(409, 'Bu istifadəçi artıq komandadadır');
  const token = newToken();
  await q('INSERT INTO invites (id,token_hash,org_id,email,role,store_ids,created_by,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7, now() + interval \'7 days\')',
    [id(), sha(token), ctx.org.id, email, role, storeIds, ctx.user.id]);
  const origin = request.headers.get('origin') || url.origin;
  return json({ link: origin + '/invite#' + token });
}

async function deleteInvite({ ctx, params }) {
  requireRole(ctx, 'owner');
  await q('DELETE FROM invites WHERE id=$1 AND org_id=$2', [uuid(params.id), ctx.org.id]);
  return json({ ok: true });
}

async function updateMember({ request, ctx, params }) {
  requireRole(ctx, 'owner');
  const userId = uuid(params.id);
  if (userId === ctx.user.id) fail(400, 'Öz rolunuzu dəyişə bilməzsiniz');
  const b = await readJson(request, 5000);
  const m = await one('SELECT role FROM memberships WHERE org_id=$1 AND user_id=$2', [ctx.org.id, userId]);
  if (!m) fail(404, 'İstifadəçi tapılmadı');
  if (m.role === 'owner') fail(400, 'Sahibin rolu dəyişdirilmir');
  const role = ['manager', 'cashier'].includes(b.role) ? b.role : m.role;
  const active = b.active !== false;
  await q('UPDATE memberships SET role=$3, store_ids=$4, active=$5 WHERE org_id=$1 AND user_id=$2', [ctx.org.id, userId, role, storeIdsInput(ctx, b.storeIds), active]);
  if (!active) await q('DELETE FROM sessions WHERE user_id=$1 AND org_id=$2', [userId, ctx.org.id]);
  return json({ ok: true });
}

// ---------- Reset ----------
async function reset({ request, ctx }) {
  requireRole(ctx, 'owner');
  const b = await readJson(request, 2000);
  if (str(b.confirm, 200) !== ctx.org.name) fail(400, 'Təsdiq üçün biznes adını dəqiq yazın');
  await tx(async run => {
    for (const t of ['returns', 'sales', 'customer_ledger', 'supplier_ledger', 'purchases', 'moves', 'expenses', 'imports', 'products', 'customers', 'suppliers'])
      await run(`DELETE FROM ${t} WHERE org_id=$1`, [ctx.org.id]);
    await run('UPDATE orgs SET next_receipt_no=1 WHERE id=$1', [ctx.org.id]);
  });
  return json({ ok: true });
}

export default [
  ['GET', '/api/bootstrap', bootstrap],
  ['PUT', '/api/settings', saveSettings],
  ['PUT', '/api/settings/sector', setSector],
  ['POST', '/api/stores', createStore],
  ['PUT', '/api/stores/:id', updateStore],
  ['POST', '/api/products', createProduct],
  ['PUT', '/api/products/:id', updateProduct],
  ['DELETE', '/api/products/:id', archiveProduct],
  ['POST', '/api/catalog', saveCatalog],
  ['GET', '/api/team', team],
  ['POST', '/api/team/invites', createInvite],
  ['DELETE', '/api/team/invites/:id', deleteInvite],
  ['PUT', '/api/team/members/:id', updateMember],
  ['POST', '/api/reset', reset],
];
export { isUuid };
