import { q, one, tx } from '../db.js';
import { json, readJson, fail, str, reqStr, money, int, uuid, isUuid, cents, fromCents } from '../http.js';
import { requireRole, requireStore, id } from '../auth.js';
import { logMove } from './core.js';

const METHODS = ['cash', 'card', 'credit'];

export async function loadSales(orgId, ids) {
  if (!ids.length) return [];
  const [sales, items, pays] = await Promise.all([
    q(`SELECT s.*, c.name AS customer_name, u.name AS cashier_name FROM sales s
       LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN users u ON u.id=s.user_id
       WHERE s.org_id=$1 AND s.id = ANY($2) ORDER BY s.at DESC`, [orgId, ids]),
    q('SELECT * FROM sale_items WHERE org_id=$1 AND sale_id = ANY($2) ORDER BY name', [orgId, ids]),
    q('SELECT * FROM sale_payments WHERE org_id=$1 AND sale_id = ANY($2)', [orgId, ids]),
  ]);
  return sales.map(s => ({
    id: s.id, store: s.store_id, at: s.at, receiptNo: s.receipt_no, subtotal: s.subtotal, discount: s.discount, total: s.total, cost: s.cost,
    returnedTotal: s.returned_total, status: s.status, customerId: s.customer_id, customerName: s.customer_name, cashier: s.cashier_name,
    items: items.filter(i => i.sale_id === s.id).map(i => ({ id: i.id, productId: i.product_id, name: i.name, brand: i.brand, sku: i.sku, qty: i.qty, price: i.price, discount: i.discount, total: i.total, cost: i.cost, returnedQty: i.returned_qty })),
    payments: pays.filter(p => p.sale_id === s.id).map(p => ({ method: p.method, amount: p.amount })),
  }));
}

async function checkout({ request, ctx }) {
  const b = await readJson(request, 200_000);
  const saleId = uuid(b.id, 'Satış ID');
  const storeId = requireStore(ctx, uuid(b.store, 'Mağaza'));
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 300) fail(400, 'Səbət boşdur');
  const wanted = new Map();
  for (const it of b.items) {
    const pid = uuid(it.id, 'Məhsul');
    const cur = wanted.get(pid) || { qty: 0, disc: 0 };
    cur.qty += int(it.qty, 'Miqdar', 1);
    cur.disc += cents(money(it.discount || 0, 'Endirim'));
    wanted.set(pid, cur);
  }
  const cartDiscC = cents(money(b.cartDiscount || 0, 'Endirim'));
  const customerId = b.customerId ? uuid(b.customerId, 'Müştəri') : null;
  if (!Array.isArray(b.payments) || b.payments.length > 5) fail(400, 'Ödəniş yanlışdır');
  const payments = b.payments.map(p => ({ method: METHODS.includes(p.method) ? p.method : fail(400, 'Ödəniş üsulu yanlışdır'), c: cents(money(p.amount, 'Ödəniş')) })).filter(p => p.c > 0);

  const saved = await tx(async run => {
    if (await run.one('SELECT id FROM sales WHERE id=$1 AND org_id=$2', [saleId, ctx.org.id])) return saleId; // idempotent retry
    const ids = [...wanted.keys()];
    const prods = await run('SELECT * FROM products WHERE org_id=$1 AND store_id=$2 AND id = ANY($3) AND NOT archived ORDER BY id FOR UPDATE', [ctx.org.id, storeId, ids]);
    if (prods.length !== ids.length) fail(409, 'Səbətdəki məhsullardan biri tapılmadı. Səhifəni yeniləyin');
    const lines = prods.map(p => {
      const w = wanted.get(p.id);
      if (p.stock < w.qty) fail(409, `"${p.name}" üçün qalıq kifayət deyil (${p.stock} əd.)`);
      const gross = cents(p.price) * w.qty;
      if (w.disc > gross) fail(400, `"${p.name}" üçün endirim məbləğdən böyükdür`);
      return { p, qty: w.qty, gross, disc: w.disc };
    });
    const afterLine = lines.reduce((s, l) => s + l.gross - l.disc, 0);
    if (cartDiscC > afterLine) fail(400, 'Endirim cəmdən böyükdür');
    // Allocate cart discount proportionally; last line absorbs rounding.
    let left = cartDiscC;
    lines.forEach((l, i) => {
      const base = l.gross - l.disc;
      const share = i === lines.length - 1 ? left : Math.min(left, Math.round(cartDiscC * (afterLine ? base / afterLine : 0)));
      left -= share; l.disc += share; l.total = l.gross - l.disc;
    });
    const subtotalC = lines.reduce((s, l) => s + l.gross, 0);
    const totalC = lines.reduce((s, l) => s + l.total, 0);
    const discountC = subtotalC - totalC;
    const costC = lines.reduce((s, l) => s + cents(l.p.cost) * l.qty, 0);
    const paidC = payments.reduce((s, p) => s + p.c, 0);
    if (paidC !== totalC) fail(400, `Ödəniş cəmi (${fromCents(paidC)}) satış məbləğinə (${fromCents(totalC)}) bərabər olmalıdır`);
    const creditC = payments.filter(p => p.method === 'credit').reduce((s, p) => s + p.c, 0);
    if (customerId && !await run.one('SELECT 1 FROM customers WHERE id=$1 AND org_id=$2', [customerId, ctx.org.id])) fail(404, 'Müştəri tapılmadı');
    if (creditC && !customerId) fail(400, 'Nisyə satış üçün müştəri seçin');
    const no = (await run.one('UPDATE orgs SET next_receipt_no = next_receipt_no + 1 WHERE id=$1 RETURNING next_receipt_no - 1 AS no', [ctx.org.id])).no;
    await run(`INSERT INTO sales (id,org_id,store_id,user_id,customer_id,receipt_no,subtotal,discount,total,cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [saleId, ctx.org.id, storeId, ctx.user.id, customerId, no, fromCents(subtotalC), fromCents(discountC), fromCents(totalC), fromCents(costC)]);
    for (const l of lines) {
      await run(`INSERT INTO sale_items (id,sale_id,org_id,product_id,name,brand,sku,qty,price,discount,total,cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id(), saleId, ctx.org.id, l.p.id, l.p.name, l.p.brand, l.p.sku, l.qty, l.p.price, fromCents(l.disc), fromCents(l.total), l.p.cost]);
      const upd = await run.one('UPDATE products SET stock = stock - $2, updated_at=now() WHERE id=$1 RETURNING *', [l.p.id, l.qty]);
      await logMove(run, ctx, upd, -l.qty, 'Satış', '#' + no);
    }
    for (const p of payments) await run('INSERT INTO sale_payments (id,sale_id,org_id,method,amount) VALUES ($1,$2,$3,$4,$5)', [id(), saleId, ctx.org.id, p.method, fromCents(p.c)]);
    if (creditC) await run(`INSERT INTO customer_ledger (id,org_id,customer_id,store_id,user_id,type,amount,sale_id,note) VALUES ($1,$2,$3,$4,$5,'sale',$6,$7,$8)`,
      [id(), ctx.org.id, customerId, storeId, ctx.user.id, fromCents(creditC), saleId, 'Nisyə satış #' + no]);
    return saleId;
  });
  const [sale] = await loadSales(ctx.org.id, [saved]);
  const products = await q('SELECT id, stock FROM products WHERE id = ANY($1)', [sale.items.map(i => i.productId).filter(Boolean)]);
  return json({ sale, stock: products });
}

async function listSales({ ctx, query }) {
  const limit = Math.min(100, Math.max(1, Number(query.get('limit')) || 50));
  const store = query.get('store');
  const stores = store && store !== 'all' ? [requireStore(ctx, uuid(store, 'Mağaza'))] : ctx.allowedIds;
  const before = query.get('before');
  const search = str(query.get('q'), 80);
  const params = [ctx.org.id, stores, limit + 1];
  let where = 's.org_id=$1 AND s.store_id = ANY($2)';
  if (before && !Number.isNaN(Date.parse(before))) { params.push(before); where += ` AND s.at < $${params.length}`; }
  if (search) {
    params.push(search);
    const n = params.length;
    where += ` AND (s.receipt_no::text = regexp_replace($${n}, '^#', '') OR EXISTS (SELECT 1 FROM customers c WHERE c.id=s.customer_id AND c.name ILIKE '%' || $${n} || '%')
      OR EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id=s.id AND (i.name ILIKE '%' || $${n} || '%' OR i.sku ILIKE '%' || $${n} || '%')))`;
  }
  const rows = await q(`SELECT s.id FROM sales s WHERE ${where} ORDER BY s.at DESC LIMIT $3`, params);
  const more = rows.length > limit;
  const sales = await loadSales(ctx.org.id, rows.slice(0, limit).map(r => r.id));
  return json({ sales, more });
}

async function getSale({ ctx, params }) {
  const [sale] = await loadSales(ctx.org.id, [uuid(params.id)]);
  if (!sale) fail(404, 'Satış tapılmadı');
  requireStore(ctx, sale.store);
  return json({ sale });
}

async function returnSale({ request, ctx, params }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 50_000);
  const saleId = uuid(params.id);
  const refundMethod = METHODS.includes(b.refundMethod) ? b.refundMethod : fail(400, 'Qaytarma üsulu yanlışdır');
  if (!Array.isArray(b.items) || !b.items.length) fail(400, 'Qaytarılacaq məhsul seçin');
  const note = str(b.note, 300);
  await tx(async run => {
    const sale = await run.one('SELECT * FROM sales WHERE id=$1 AND org_id=$2 FOR UPDATE', [saleId, ctx.org.id]);
    if (!sale) fail(404, 'Satış tapılmadı');
    requireStore(ctx, sale.store_id);
    if (refundMethod === 'credit' && !sale.customer_id) fail(400, 'Bu satışda müştəri yoxdur; nisyə balansına qaytarmaq olmaz');
    const items = await run('SELECT * FROM sale_items WHERE sale_id=$1 ORDER BY id FOR UPDATE', [saleId]);
    const retId = id();
    let totalC = 0, costC = 0;
    const lines = [];
    for (const r of b.items) {
      const it = items.find(i => i.id === uuid(r.saleItemId, 'Satış sətri'));
      if (!it) fail(404, 'Satış sətri tapılmadı');
      const qty = int(r.qty, 'Miqdar', 0);
      if (!qty) continue;
      if (qty > it.qty - it.returned_qty) fail(400, `"${it.name}" üçün qaytarıla bilən miqdar ${it.qty - it.returned_qty}`);
      const lt = cents(it.total);
      const amount = Math.round(lt * (it.returned_qty + qty) / it.qty) - Math.round(lt * it.returned_qty / it.qty);
      const cost = cents(it.cost) * qty;
      totalC += amount; costC += cost;
      lines.push({ it, qty, amount, cost });
    }
    if (!lines.length) fail(400, 'Qaytarılacaq miqdar seçin');
    await run('INSERT INTO returns (id,org_id,sale_id,store_id,user_id,total,cost,refund_method,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [retId, ctx.org.id, saleId, sale.store_id, ctx.user.id, fromCents(totalC), fromCents(costC), refundMethod, note]);
    for (const l of lines) {
      await run('INSERT INTO return_items (id,return_id,org_id,sale_item_id,product_id,brand,qty,amount,cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [id(), retId, ctx.org.id, l.it.id, l.it.product_id, l.it.brand, l.qty, fromCents(l.amount), fromCents(l.cost)]);
      await run('UPDATE sale_items SET returned_qty = returned_qty + $2 WHERE id=$1', [l.it.id, l.qty]);
      if (l.it.product_id) {
        const p = await run.one('UPDATE products SET stock = stock + $2, updated_at=now() WHERE id=$1 RETURNING *', [l.it.product_id, l.qty]);
        if (p) await logMove(run, ctx, p, l.qty, 'Qaytarma', '#' + sale.receipt_no);
      }
    }
    const after = await run.one('SELECT SUM(qty) AS q, SUM(returned_qty) AS r FROM sale_items WHERE sale_id=$1', [saleId]);
    const status = after.r >= after.q ? 'returned' : 'partially_returned';
    await run('UPDATE sales SET returned_total = returned_total + $2, status=$3 WHERE id=$1', [saleId, fromCents(totalC), status]);
    if (refundMethod === 'credit') await run(`INSERT INTO customer_ledger (id,org_id,customer_id,store_id,user_id,type,amount,sale_id,note) VALUES ($1,$2,$3,$4,$5,'return',$6,$7,$8)`,
      [id(), ctx.org.id, sale.customer_id, sale.store_id, ctx.user.id, -fromCents(totalC), saleId, 'Qaytarma #' + sale.receipt_no]);
  });
  const [sale] = await loadSales(ctx.org.id, [saleId]);
  const products = await q('SELECT id, stock FROM products WHERE id = ANY($1)', [sale.items.map(i => i.productId).filter(Boolean)]);
  return json({ sale, stock: products });
}

// ---------- Customers ----------
async function customerBalance(customerId) {
  return (await one('SELECT COALESCE(SUM(amount),0) AS b FROM customer_ledger WHERE customer_id=$1', [customerId])).b;
}

async function createCustomer({ request, ctx }) {
  const b = await readJson(request, 5000);
  const c = { id: id(), name: reqStr(b.name, 'Müştəri adı', 150), phone: str(b.phone, 40), note: str(b.note, 300) };
  await q('INSERT INTO customers (id,org_id,name,phone,note) VALUES ($1,$2,$3,$4,$5)', [c.id, ctx.org.id, c.name, c.phone, c.note]);
  return json({ customer: { ...c, balance: 0 } });
}

async function updateCustomer({ request, ctx, params }) {
  requireRole(ctx, 'owner', 'manager');
  const b = await readJson(request, 5000);
  const rows = await q('UPDATE customers SET name=$3, phone=$4, note=$5 WHERE id=$1 AND org_id=$2 RETURNING id,name,phone,note',
    [uuid(params.id), ctx.org.id, reqStr(b.name, 'Müştəri adı', 150), str(b.phone, 40), str(b.note, 300)]);
  if (!rows.length) fail(404, 'Müştəri tapılmadı');
  return json({ customer: { ...rows[0], balance: await customerBalance(rows[0].id) } });
}

async function customerLedger({ ctx, params }) {
  const cid = uuid(params.id);
  const c = await one('SELECT id,name,phone,note FROM customers WHERE id=$1 AND org_id=$2', [cid, ctx.org.id]);
  if (!c) fail(404, 'Müştəri tapılmadı');
  const rows = await q(`SELECT l.at, l.type, l.amount, l.method, l.note, l.sale_id, s.name AS store FROM customer_ledger l LEFT JOIN stores s ON s.id=l.store_id
    WHERE l.customer_id=$1 ORDER BY l.at DESC LIMIT 300`, [cid]);
  return json({ customer: { ...c, balance: await customerBalance(cid) }, ledger: rows });
}

async function customerPayment({ request, ctx, params }) {
  const b = await readJson(request, 5000);
  const cid = uuid(params.id);
  const amount = money(b.amount, 'Məbləğ');
  if (!amount) fail(400, 'Məbləğ daxil edin');
  const method = ['cash', 'card'].includes(b.method) ? b.method : 'cash';
  const storeId = b.store ? requireStore(ctx, uuid(b.store, 'Mağaza')) : ctx.allowedIds[0];
  await tx(async run => {
    const c = await run.one('SELECT id FROM customers WHERE id=$1 AND org_id=$2 FOR UPDATE', [cid, ctx.org.id]);
    if (!c) fail(404, 'Müştəri tapılmadı');
    const bal = (await run.one('SELECT COALESCE(SUM(amount),0) AS b FROM customer_ledger WHERE customer_id=$1', [cid])).b;
    if (cents(amount) > cents(bal)) fail(400, `Ödəniş borcdan (${bal} ₼) çox ola bilməz`);
    await run(`INSERT INTO customer_ledger (id,org_id,customer_id,store_id,user_id,type,amount,method,note) VALUES ($1,$2,$3,$4,$5,'payment',$6,$7,$8)`,
      [id(), ctx.org.id, cid, storeId, ctx.user.id, -amount, method, str(b.note, 300) || 'Borc ödənişi']);
  });
  return json({ balance: await customerBalance(cid) });
}

export default [
  ['POST', '/api/sales', checkout],
  ['GET', '/api/sales', listSales],
  ['GET', '/api/sales/:id', getSale],
  ['POST', '/api/sales/:id/return', returnSale],
  ['POST', '/api/customers', createCustomer],
  ['PUT', '/api/customers/:id', updateCustomer],
  ['GET', '/api/customers/:id/ledger', customerLedger],
  ['POST', '/api/customers/:id/payments', customerPayment],
];
export { isUuid };
