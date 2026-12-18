import { q, one, tx } from '../db.js';
import { json, readJson, fail, str, reqStr, money, int, uuid, cents, fromCents } from '../http.js';
import { requireRole, requireStore, id } from '../auth.js';
import { logMove, productOut, normCode } from './core.js';
import { SECTORS, CATALOG } from '../constants.js';

const storesFilter = (ctx, v) => (v && v !== 'all' ? [requireStore(ctx, uuid(v, 'Mağaza'))] : ctx.allowedIds);

// ---------- Adjust & transfer ----------
async function adjust({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 5000);
  const qty = int(b.qty, 'Miqdar', 1);
  const dir = b.type === 'in' ? 1 : b.type === 'out' ? -1 : fail(400, 'Əməliyyat yanlışdır');
  const row = await tx(async run => {
    const p = await run.one('SELECT * FROM products WHERE id=$1 AND org_id=$2 AND NOT archived FOR UPDATE', [uuid(b.id, 'Məhsul'), ctx.org.id]);
    if (!p) fail(404, 'Məhsul tapılmadı');
    requireStore(ctx, p.store_id);
    if (p.stock + dir * qty < 0) fail(400, `Qalıq kifayət deyil (${p.stock} əd.)`);
    const r = await run.one('UPDATE products SET stock=stock+$2, updated_at=now() WHERE id=$1 RETURNING *', [p.id, dir * qty]);
    await logMove(run, ctx, r, dir * qty, dir > 0 ? 'Anbara giriş' : 'Anbardan çıxış', str(b.note, 300));
    return r;
  });
  return json({ product: productOut(row) });
}

async function transfer({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 5000);
  const qty = int(b.qty, 'Miqdar', 1);
  const to = requireStore(ctx, uuid(b.to, 'Qəbul edən mağaza'));
  const result = await tx(async run => {
    const p = await run.one('SELECT * FROM products WHERE id=$1 AND org_id=$2 AND NOT archived FOR UPDATE', [uuid(b.id, 'Məhsul'), ctx.org.id]);
    if (!p) fail(404, 'Məhsul tapılmadı');
    requireStore(ctx, p.store_id);
    if (p.store_id === to) fail(400, 'Göndərən və qəbul edən mağaza eynidir');
    if (qty > p.stock) fail(400, `Qalıq kifayət deyil (${p.stock} əd.)`);
    const matches = await run(`SELECT * FROM products WHERE org_id=$1 AND store_id=$2 AND NOT archived
      AND (($3 <> '' AND lower(sku)=lower($3)) OR ($4 <> '' AND barcode=$4)) ORDER BY id FOR UPDATE`, [ctx.org.id, to, p.sku, p.barcode]);
    if (matches.length > 1) fail(409, 'Qəbul edən mağazada artikul və barkod fərqli məhsullara uyğundur');
    let dest = matches[0];
    if (!dest) {
      dest = await run.one(`INSERT INTO products (id,org_id,store_id,name,sector,cat,brand,sku,barcode,oem,fit,bin,cost,price,stock,min_stock)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'',$12,$13,0,$14) RETURNING *`,
        [id(), ctx.org.id, to, p.name, p.sector, p.cat, p.brand, p.sku, p.barcode, p.oem, p.fit, p.cost, p.price, p.min_stock]);
    }
    const src = await run.one('UPDATE products SET stock=stock-$2, updated_at=now() WHERE id=$1 RETURNING *', [p.id, qty]);
    const dst = await run.one('UPDATE products SET stock=stock+$2, updated_at=now() WHERE id=$1 RETURNING *', [dest.id, qty]);
    await logMove(run, ctx, src, -qty, 'Transfer çıxışı');
    await logMove(run, ctx, dst, qty, 'Transfer girişi');
    return [src, dst];
  });
  return json({ products: result.map(productOut) });
}

async function moves({ ctx, query }) {
  const limit = Math.min(200, Number(query.get('limit')) || 100);
  const params = [ctx.org.id, storesFilter(ctx, query.get('store')), limit + 1];
  let where = 'm.org_id=$1 AND m.store_id = ANY($2)';
  const before = query.get('before');
  if (before && !Number.isNaN(Date.parse(before))) { params.push(before); where += ` AND m.at < $${params.length}`; }
  const rows = await q(`SELECT m.at, m.store_id AS store, m.name, m.type, m.delta, m.stock_after AS stock, m.note, u.name AS user_name
    FROM moves m LEFT JOIN users u ON u.id=m.user_id WHERE ${where} ORDER BY m.at DESC, m.id LIMIT $3`, params);
  return json({ moves: rows.slice(0, limit), more: rows.length > limit });
}

// ---------- Expenses ----------
async function listExpenses({ ctx, query }) {
  const days = Math.min(3650, Math.max(1, Number(query.get('days')) || 30));
  const stores = storesFilter(ctx, query.get('store'));
  const rows = await q(`SELECT e.id, e.at, e.store_id AS store, e.category, e.note, e.amount, u.name AS user_name FROM expenses e LEFT JOIN users u ON u.id=e.user_id
    WHERE e.org_id=$1 AND e.store_id = ANY($2) AND e.at >= now() - ($3 || ' days')::interval ORDER BY e.at DESC LIMIT 1000`, [ctx.org.id, stores, String(days)]);
  const total = await one(`SELECT COALESCE(SUM(amount),0) AS t FROM expenses WHERE org_id=$1 AND store_id = ANY($2) AND at >= now() - ($3 || ' days')::interval`, [ctx.org.id, stores, String(days)]);
  return json({ expenses: rows, total: total.t });
}

async function addExpense({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 5000);
  const e = { id: id(), store: requireStore(ctx, uuid(b.store, 'Mağaza')), category: reqStr(b.category, 'Kateqoriya', 80), note: str(b.note, 300), amount: money(b.amount) };
  if (!e.amount) fail(400, 'Məbləğ daxil edin');
  await q('INSERT INTO expenses (id,org_id,store_id,user_id,category,note,amount) VALUES ($1,$2,$3,$4,$5,$6,$7)', [e.id, ctx.org.id, e.store, ctx.user.id, e.category, e.note, e.amount]);
  return json({ expense: e });
}

// ---------- Suppliers & purchases ----------
async function supplierBalance(sid) {
  return (await one('SELECT COALESCE(SUM(amount),0) AS b FROM supplier_ledger WHERE supplier_id=$1', [sid])).b;
}

async function createSupplier({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 5000);
  const s = { id: id(), name: reqStr(b.name, 'Təchizatçı adı', 150), phone: str(b.phone, 40), note: str(b.note, 300) };
  await q('INSERT INTO suppliers (id,org_id,name,phone,note) VALUES ($1,$2,$3,$4,$5)', [s.id, ctx.org.id, s.name, s.phone, s.note]);
  return json({ supplier: { ...s, balance: 0 } });
}

async function updateSupplier({ request, ctx, params }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 5000);
  const rows = await q('UPDATE suppliers SET name=$3, phone=$4, note=$5 WHERE id=$1 AND org_id=$2 RETURNING id,name,phone,note',
    [uuid(params.id), ctx.org.id, reqStr(b.name, 'Təchizatçı adı', 150), str(b.phone, 40), str(b.note, 300)]);
  if (!rows.length) fail(404, 'Təchizatçı tapılmadı');
  return json({ supplier: { ...rows[0], balance: await supplierBalance(rows[0].id) } });
}

async function supplierLedger({ ctx, params }) {
  requireRole(ctx, 'owner', 'manager');
  const sid = uuid(params.id);
  const s = await one('SELECT id,name,phone,note FROM suppliers WHERE id=$1 AND org_id=$2', [sid, ctx.org.id]);
  if (!s) fail(404, 'Təchizatçı tapılmadı');
  const rows = await q('SELECT at, type, amount, method, note, purchase_id FROM supplier_ledger WHERE supplier_id=$1 ORDER BY at DESC LIMIT 300', [sid]);
  return json({ supplier: { ...s, balance: await supplierBalance(sid) }, ledger: rows });
}

async function supplierPayment({ request, ctx, params }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 5000);
  const sid = uuid(params.id);
  const amount = money(b.amount);
  if (!amount) fail(400, 'Məbləğ daxil edin');
  await tx(async run => {
    if (!await run.one('SELECT id FROM suppliers WHERE id=$1 AND org_id=$2 FOR UPDATE', [sid, ctx.org.id])) fail(404, 'Təchizatçı tapılmadı');
    const bal = (await run.one('SELECT COALESCE(SUM(amount),0) AS b FROM supplier_ledger WHERE supplier_id=$1', [sid])).b;
    if (cents(amount) > cents(bal)) fail(400, `Ödəniş borcdan (${bal} ₼) çox ola bilməz`);
    await run(`INSERT INTO supplier_ledger (id,org_id,supplier_id,user_id,type,amount,method,note) VALUES ($1,$2,$3,$4,'payment',$5,$6,$7)`,
      [id(), ctx.org.id, sid, ctx.user.id, -amount, ['cash', 'card', 'bank'].includes(b.method) ? b.method : 'cash', str(b.note, 300) || 'Təchizatçıya ödəniş']);
  });
  return json({ balance: await supplierBalance(sid) });
}

async function listPurchases({ ctx, query }) {
  requireRole(ctx, 'owner', 'manager');
  const params = [ctx.org.id, storesFilter(ctx, query.get('store'))];
  let where = 'p.org_id=$1 AND p.store_id = ANY($2)';
  const before = query.get('before');
  if (before && !Number.isNaN(Date.parse(before))) { params.push(before); where += ` AND p.at < $${params.length}`; }
  const rows = await q(`SELECT p.id, p.at, p.store_id AS store, p.doc_no, p.total, p.paid, p.note, s.name AS supplier, u.name AS user_name,
      (SELECT json_agg(json_build_object('name',i.name,'qty',i.qty,'cost',i.cost)) FROM purchase_items i WHERE i.purchase_id=p.id) AS items
    FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN users u ON u.id=p.user_id WHERE ${where} ORDER BY p.at DESC LIMIT 101`, params);
  return json({ purchases: rows.slice(0, 100), more: rows.length > 100 });
}

async function createPurchase({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 300_000);
  const storeId = requireStore(ctx, uuid(b.store, 'Mağaza'));
  const supplierId = b.supplierId ? uuid(b.supplierId, 'Təchizatçı') : null;
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 500) fail(400, 'Mədaxil üçün məhsul əlavə edin');
  const wanted = new Map();
  for (const it of b.items) {
    const pid = uuid(it.id, 'Məhsul');
    if (wanted.has(pid)) fail(400, 'Eyni məhsul iki dəfə əlavə edilib');
    wanted.set(pid, { qty: int(it.qty, 'Miqdar', 1), cost: money(it.cost, 'Alış qiyməti') });
  }
  const purchaseId = id();
  const updated = await tx(async run => {
    if (supplierId && !await run.one('SELECT 1 FROM suppliers WHERE id=$1 AND org_id=$2', [supplierId, ctx.org.id])) fail(404, 'Təchizatçı tapılmadı');
    const prods = await run('SELECT * FROM products WHERE org_id=$1 AND store_id=$2 AND id = ANY($3) AND NOT archived ORDER BY id FOR UPDATE', [ctx.org.id, storeId, [...wanted.keys()]]);
    if (prods.length !== wanted.size) fail(404, 'Məhsullardan biri bu mağazada tapılmadı');
    const totalC = prods.reduce((s, p) => s + cents(wanted.get(p.id).cost) * wanted.get(p.id).qty, 0);
    const paid = supplierId ? money(b.paid ?? fromCents(totalC), 'Ödənilən məbləğ') : fromCents(totalC);
    if (cents(paid) > totalC) fail(400, 'Ödənilən məbləğ cəmdən çox ola bilməz');
    await run('INSERT INTO purchases (id,org_id,store_id,supplier_id,user_id,doc_no,total,paid,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [purchaseId, ctx.org.id, storeId, supplierId, ctx.user.id, str(b.docNo, 60), fromCents(totalC), paid, str(b.note, 300)]);
    const out = [];
    for (const p of prods) {
      const w = wanted.get(p.id);
      // Weighted average cost
      const newCost = p.stock > 0 ? fromCents((cents(p.cost) * p.stock + cents(w.cost) * w.qty) / (p.stock + w.qty)) : w.cost;
      await run('INSERT INTO purchase_items (id,purchase_id,org_id,product_id,name,qty,cost) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id(), purchaseId, ctx.org.id, p.id, p.name, w.qty, w.cost]);
      const r = await run.one('UPDATE products SET stock=stock+$2, cost=$3, updated_at=now() WHERE id=$1 RETURNING *', [p.id, w.qty, newCost]);
      await logMove(run, ctx, r, w.qty, 'Mədaxil', str(b.docNo, 60));
      out.push(r);
    }
    if (supplierId) {
      await run(`INSERT INTO supplier_ledger (id,org_id,supplier_id,user_id,type,amount,purchase_id,note) VALUES ($1,$2,$3,$4,'purchase',$5,$6,$7)`,
        [id(), ctx.org.id, supplierId, ctx.user.id, fromCents(totalC), purchaseId, 'Mədaxil ' + (str(b.docNo, 60) || '')]);
      if (paid > 0) await run(`INSERT INTO supplier_ledger (id,org_id,supplier_id,user_id,type,amount,method,purchase_id,note) VALUES ($1,$2,$3,$4,'payment',$5,'cash',$6,'Mədaxil zamanı ödəniş')`,
        [id(), ctx.org.id, supplierId, ctx.user.id, -paid, purchaseId]);
    }
    return out;
  });
  return json({ products: updated.map(productOut), supplierBalance: supplierId ? await supplierBalance(supplierId) : null });
}

// ---------- Excel import (chunked) ----------
const IMPORT_FIELDS = ['name', 'sku', 'barcode', 'cat', 'brand', 'oem', 'fit', 'bin', 'sector', 'cost', 'price', 'stock'];

async function importChunk({ request, ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 4_000_000);
  const storeId = requireStore(ctx, uuid(b.store, 'Mağaza'));
  const sector = SECTORS.includes(b.sector) ? b.sector : ctx.org.sector;
  const mode = b.mode === 'update' ? 'update' : 'skip';
  const dry = !!b.dry;
  if (!Array.isArray(b.rows) || b.rows.length > 2500) fail(400, 'Sətir sayı yanlışdır (bir sorğuda maksimum 2500)');
  const plan = { add: [], update: [], skip: [], errors: [] };

  await tx(async run => {
    const skus = b.rows.map(r => str(r.sku, 120).toLowerCase()).filter(Boolean);
    const barcodes = b.rows.map(r => str(r.barcode, 60)).filter(Boolean);
    const existing = await run(`SELECT * FROM products WHERE org_id=$1 AND store_id=$2 AND NOT archived AND (lower(sku) = ANY($3) OR (barcode <> '' AND barcode = ANY($4)))
      ORDER BY id ${dry ? '' : 'FOR UPDATE'}`, [ctx.org.id, storeId, skus, barcodes]);
    for (const r of b.rows) {
      const line = int(r.line ?? 0, 'Sətir');
      const has = k => Object.prototype.hasOwnProperty.call(r, k) && r[k] !== null && String(r[k]).trim() !== '';
      const name = str(r.name, 200);
      if (!name) { plan.errors.push(`Sətir ${line}: məhsul adı yoxdur`); continue; }
      const sku = str(r.sku, 120), barcode = str(r.barcode, 60);
      const matches = existing.filter(x => (sku && x.sku.toLowerCase() === sku.toLowerCase()) || (barcode && x.barcode && x.barcode === barcode));
      if (matches.length > 1) { plan.errors.push(`Sətir ${line}: SKU və barkod fərqli məhsullara aiddir`); continue; }
      const old = matches[0];
      if (old && mode === 'skip') { plan.skip.push(line); continue; }
      const o = old ? { ...old } : { store_id: storeId, sector, cat: '', brand: '', sku: '', barcode: '', oem: '', fit: '', bin: '', cost: 0, price: 0, stock: 0, min_stock: null };
      o.name = name;
      const lim = { sku: 120, barcode: 60, cat: 80, brand: 120, oem: 1000, fit: 500, bin: 60, sector: 80 };
      for (const k of Object.keys(lim)) if (has(k)) o[k] = str(r[k], lim[k]);
      if (!SECTORS.includes(o.sector)) o.sector = sector;
      if (!o.cat) o.cat = (CATALOG[o.sector] || ['Digər'])[0];
      let bad = false;
      for (const k of ['cost', 'price', 'stock']) if (has(k)) {
        const n = Number(r[k]);
        if (!Number.isFinite(n) || n < 0 || n > 1e10 || (k === 'stock' && !Number.isInteger(n))) bad = true; else o[k] = k === 'stock' ? n : Math.round(n * 100) / 100;
      }
      if (bad) { plan.errors.push(`Sətir ${line}: qiymət və ya qalıq yanlışdır`); continue; }
      if (old && plan.update.some(u => u.id === old.id)) { plan.skip.push(line); continue; }
      (old ? plan.update : plan.add).push({ ...o, id: old?.id, oldStock: old?.stock });
    }
    if (dry) return;
    for (const p of plan.add) {
      const r = await run.one(`INSERT INTO products (id,org_id,store_id,name,sector,cat,brand,sku,barcode,oem,fit,bin,cost,price,stock)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
        [id(), ctx.org.id, storeId, p.name, p.sector, p.cat, p.brand, p.sku, p.barcode, p.oem, p.fit, p.bin, p.cost, p.price, p.stock]);
      if (r.stock) await logMove(run, ctx, r, r.stock, 'Excel idxalı');
    }
    for (const p of plan.update) {
      const r = await run.one(`UPDATE products SET name=$2,sector=$3,cat=$4,brand=$5,sku=$6,barcode=$7,oem=$8,fit=$9,bin=$10,cost=$11,price=$12,stock=$13,updated_at=now() WHERE id=$1 RETURNING *`,
        [p.id, p.name, p.sector, p.cat, p.brand, p.sku, p.barcode, p.oem, p.fit, p.bin, p.cost, p.price, p.stock]);
      if (r.stock !== p.oldStock) await logMove(run, ctx, r, r.stock - p.oldStock, 'Excel yeniləmə');
    }
    const importId = uuid(b.importId, 'İdxal ID');
    await run(`INSERT INTO imports (id,org_id,store_id,user_id,file,added,updated,skipped) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (id) DO UPDATE SET added=imports.added+EXCLUDED.added, updated=imports.updated+EXCLUDED.updated, skipped=imports.skipped+EXCLUDED.skipped`,
      [importId, ctx.org.id, storeId, ctx.user.id, str(b.file, 200) || 'Excel', plan.add.length, plan.update.length, plan.skip.length + plan.errors.length + int(b.extraSkipped ?? 0, 'Keçilən')]);
    if (b.signature && b.mapping && typeof b.mapping === 'object') {
      const mapping = Object.fromEntries(Object.entries(b.mapping).filter(([k, v]) => IMPORT_FIELDS.includes(k) && Number.isInteger(v)));
      await run(`INSERT INTO import_mappings (org_id,signature,mapping) VALUES ($1,$2,$3) ON CONFLICT (org_id,signature) DO UPDATE SET mapping=EXCLUDED.mapping, updated_at=now()`,
        [ctx.org.id, str(b.signature, 5000), JSON.stringify(mapping)]);
    }
  });
  const view = p => ({ name: p.name, sku: p.sku, cost: p.cost, price: p.price, stock: p.stock });
  return json({
    counts: { add: plan.add.length, update: plan.update.length, skip: plan.skip.length, errors: plan.errors.length },
    errors: plan.errors.slice(0, 50),
    preview: [...plan.add.map(p => ({ ...view(p), action: 'Yeni' })), ...plan.update.map(p => ({ ...view(p), action: 'Yenilə' }))].slice(0, 30),
  });
}

async function listImports({ ctx }) {
  requireRole(ctx, 'owner', 'manager');
  const rows = await q('SELECT at, store_id AS store, file, added, updated, skipped FROM imports WHERE org_id=$1 AND store_id = ANY($2) ORDER BY at DESC LIMIT 100', [ctx.org.id, ctx.allowedIds]);
  return json({ imports: rows });
}

export default [
  ['POST', '/api/stock/adjust', adjust],
  ['POST', '/api/stock/transfer', transfer],
  ['GET', '/api/moves', moves],
  ['GET', '/api/expenses', listExpenses],
  ['POST', '/api/expenses', addExpense],
  ['POST', '/api/suppliers', createSupplier],
  ['PUT', '/api/suppliers/:id', updateSupplier],
  ['GET', '/api/suppliers/:id/ledger', supplierLedger],
  ['POST', '/api/suppliers/:id/payments', supplierPayment],
  ['GET', '/api/purchases', listPurchases],
  ['POST', '/api/purchases', createPurchase],
  ['POST', '/api/import', importChunk],
  ['GET', '/api/imports', listImports],
];
export { normCode };
