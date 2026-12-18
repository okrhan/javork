// Run: DATABASE_URL=postgres://... node test/api.test.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { handle } from '../lib/api.js';
import { q, closeDb } from '../lib/db.js';

const origin = 'http://local.test';
function client() {
  let cookie = '';
  const call = async (method, path, body, opts = {}) => {
    const headers = { host: 'local.test', cookie };
    if (method !== 'GET') headers.origin = opts.origin || origin;
    if (body) headers['content-type'] = 'application/json';
    const r = await handle(new Request(origin + path, { method, headers, body: body ? JSON.stringify(body) : undefined }));
    const sc = r.headers.getSetCookie?.() || [];
    for (const c of sc) { const v = c.split(';')[0]; cookie = v.endsWith('=') ? '' : v; }
    const data = await r.json().catch(() => null);
    return { status: r.status, data };
  };
  return call;
}
const ok = (r, msg) => { assert.ok(r.status < 300, (msg || '') + ' ' + r.status + ' ' + JSON.stringify(r.data)); return r.data; };
const tag = randomUUID().slice(0, 8);

const A = client(), B = client(), C = client(), anon = client();
assert.equal((await anon('GET', '/api/bootstrap')).status, 401);
ok(await A('POST', '/api/auth/register', { company: 'Test A ' + tag, name: 'Owner A', email: `a-${tag}@x.az`, password: 'password1', storeName: 'Mərkəz' }), 'register A');
assert.equal((await anon('POST', '/api/auth/register', { company: 'X', name: 'X', email: `a-${tag}@x.az`, password: 'password1' })).status, 409);
ok(await B('POST', '/api/auth/register', { company: 'Test B ' + tag, name: 'Owner B', email: `b-${tag}@x.az`, password: 'password1' }), 'register B');
assert.equal((await A('POST', '/api/products', { name: 'x' }, { origin: 'http://evil.test' })).status, 403, 'cross-origin');

let boot = ok(await A('GET', '/api/bootstrap'));
const s1 = boot.stores[0].id;
const s2 = ok(await A('POST', '/api/stores', { name: 'Filial 2', brand: 'Test' })).store.id;
const p1 = ok(await A('POST', '/api/products', { store: s1, name: 'Yağ filtri', sku: 'W 712/95', barcode: '4011558738600', cost: 10, price: 20, stock: 3, brand: 'MANN' })).product;
assert.equal((await A('POST', '/api/products', { store: s1, name: 'Dup', sku: 'w 712/95', cost: 1, price: 2, stock: 0 })).status, 409, 'duplicate sku');

// Isolation: B cannot see or sell A's product
const bootB = ok(await B('GET', '/api/bootstrap'));
assert.equal(bootB.products.length, 0);
assert.equal((await B('POST', '/api/sales', { id: randomUUID(), store: s1, items: [{ id: p1.id, qty: 1 }], payments: [{ method: 'cash', amount: 20 }] })).status, 403);

// Concurrency: 3 in stock, 5 parallel sales of 1 -> exactly 3 succeed
const results = await Promise.all(Array.from({ length: 5 }, () => A('POST', '/api/sales', { id: randomUUID(), store: s1, items: [{ id: p1.id, qty: 1 }], payments: [{ method: 'cash', amount: 20 }] })));
assert.equal(results.filter(r => r.status === 200).length, 3, 'only 3 sales succeed');
assert.equal(results.filter(r => r.status === 409).length, 2);
boot = ok(await A('GET', '/api/bootstrap'));
assert.equal(boot.products.find(p => p.id === p1.id).stock, 0);

// Purchase restocks with weighted average cost
const cust = ok(await A('POST', '/api/customers', { name: 'Elvin', phone: '050' })).customer;
const sup = ok(await A('POST', '/api/suppliers', { name: 'Təchizatçı' })).supplier;
const pur = ok(await A('POST', '/api/purchases', { store: s1, supplierId: sup.id, docNo: 'QF-1', paid: 50, items: [{ id: p1.id, qty: 10, cost: 12 }] }));
assert.equal(pur.products[0].stock, 10);
assert.equal(pur.products[0].cost, 12);
assert.equal(pur.supplierBalance, 70);

// Idempotent sale + discounts + mixed payment with credit
const saleId = randomUUID();
const body = { id: saleId, store: s1, customerId: cust.id, items: [{ id: p1.id, qty: 3, discount: 5 }], cartDiscount: 5, payments: [{ method: 'cash', amount: 20 }, { method: 'credit', amount: 30 }] };
const sale = ok(await A('POST', '/api/sales', body)).sale;
assert.equal(sale.total, 50); assert.equal(sale.discount, 10); assert.equal(sale.subtotal, 60);
ok(await A('POST', '/api/sales', body), 'idempotent retry');
boot = ok(await A('GET', '/api/bootstrap'));
assert.equal(boot.products.find(p => p.id === p1.id).stock, 7, 'retry did not double-sell');
assert.equal(boot.customers.find(c => c.id === cust.id).balance, 30);
assert.equal((await A('POST', '/api/sales', { id: randomUUID(), store: s1, items: [{ id: p1.id, qty: 1 }], payments: [{ method: 'credit', amount: 20 }] })).status, 400, 'credit needs customer');
assert.equal((await A('POST', '/api/sales', { id: randomUUID(), store: s1, items: [{ id: p1.id, qty: 1 }], payments: [{ method: 'cash', amount: 19 }] })).status, 400, 'payment mismatch');

// Partial return to customer balance
const ret = ok(await A('POST', `/api/sales/${saleId}/return`, { refundMethod: 'credit', items: [{ saleItemId: sale.items[0].id, qty: 1 }] })).sale;
assert.equal(ret.status, 'partially_returned');
assert.equal(ret.returnedTotal, 16.67);
boot = ok(await A('GET', '/api/bootstrap'));
assert.equal(boot.products.find(p => p.id === p1.id).stock, 8);
assert.equal(boot.customers.find(c => c.id === cust.id).balance, 13.33);
const ret2 = ok(await A('POST', `/api/sales/${saleId}/return`, { refundMethod: 'cash', items: [{ saleItemId: sale.items[0].id, qty: 2 }] })).sale;
assert.equal(ret2.status, 'returned'); assert.equal(ret2.returnedTotal, 50, 'returns sum exactly to total');
assert.equal((await A('POST', `/api/sales/${saleId}/return`, { refundMethod: 'cash', items: [{ saleItemId: sale.items[0].id, qty: 1 }] })).status, 400, 'over-return');
ok(await A('POST', `/api/customers/${cust.id}/payments`, { amount: 13.33, method: 'cash', store: s1 }));
assert.equal((await A('POST', `/api/customers/${cust.id}/payments`, { amount: 1, method: 'cash' })).status, 400, 'overpay');

// Transfer
const tr = ok(await A('POST', '/api/stock/transfer', { id: p1.id, to: s2, qty: 3 })).products;
assert.equal(tr[0].stock, 7); assert.equal(tr[1].stock, 3); assert.equal(tr[1].store, s2);

// Report
const rep = ok(await A('GET', '/api/report?days=7'));
assert.equal(rep.series.length, 7);
assert.equal(Math.round(rep.totals.rev * 100) / 100, 60, 'revenue net of returns: 3x20 cash sales + 50 - 50 returned');

// Import: dry run then commit
const rows = [{ line: 2, name: 'Yağ filtri', sku: 'W 712/95', stock: 15, price: 22 }, { line: 3, name: 'Şam', sku: 'NGK-1', cost: '5', price: '9', stock: '4' }, { line: 4, name: '', sku: 'x' }, { line: 5, name: 'Pis', sku: 'P', stock: '-1' }];
const dry = ok(await A('POST', '/api/import', { store: s1, mode: 'update', dry: true, rows }));
assert.deepEqual(dry.counts, { add: 1, update: 1, skip: 0, errors: 2 });
const importId = randomUUID();
ok(await A('POST', '/api/import', { store: s1, mode: 'update', rows, importId, file: 'test.xlsx', signature: 'sig', mapping: { name: 0, sku: 1 } }));
boot = ok(await A('GET', '/api/bootstrap'));
assert.equal(boot.products.find(p => p.id === p1.id).stock, 15);
assert.equal(boot.importMappings.length, 1);
assert.equal(ok(await A('GET', '/api/imports')).imports[0].added, 1);

// Team: invite cashier restricted to store 2
const inv = ok(await A('POST', '/api/team/invites', { email: `c-${tag}@x.az`, role: 'cashier', storeIds: [s2] }));
const token = inv.link.split('#')[1];
assert.equal(ok(await anon('GET', '/api/invite/' + token)).role, 'cashier');
ok(await C('POST', '/api/invite/accept', { token, name: 'Kassir', password: 'password2' }));
assert.equal((await anon('POST', '/api/invite/accept', { token, name: 'X', password: 'password2' })).status, 404, 'invite single use');
const bootC = ok(await C('GET', '/api/bootstrap'));
assert.equal(bootC.role, 'cashier');
assert.deepEqual(bootC.stores.map(s => s.id), [s2]);
assert.ok(bootC.products.every(p => p.store === s2));
assert.equal((await C('POST', '/api/products', { store: s2, name: 'x', cost: 1, price: 1, stock: 1 })).status, 403, 'cashier cannot create product');
assert.equal((await C('POST', '/api/sales', { id: randomUUID(), store: s1, items: [{ id: p1.id, qty: 1 }], payments: [{ method: 'cash', amount: 22 }] })).status, 403, 'cashier other store');
const p2 = bootC.products[0];
ok(await C('POST', '/api/sales', { id: randomUUID(), store: s2, items: [{ id: p2.id, qty: 1 }], payments: [{ method: 'card', amount: p2.price }] }), 'cashier sells');
assert.equal((await C('GET', '/api/team')).status, 403);
// Deactivate cashier -> session invalid
const team = ok(await A('GET', '/api/team'));
const cashier = team.members.find(m => m.role === 'cashier');
ok(await A('PUT', '/api/team/members/' + cashier.id, { role: 'cashier', storeIds: [s2], active: false }));
assert.equal((await C('GET', '/api/bootstrap')).status, 401);
assert.equal((await C('POST', '/api/auth/login', { email: `c-${tag}@x.az`, password: 'password2' })).status, 403);

// Login / logout
const A2 = client();
assert.equal((await A2('POST', '/api/auth/login', { email: `a-${tag}@x.az`, password: 'wrongpass' })).status, 401);
ok(await A2('POST', '/api/auth/login', { email: `A-${tag}@x.az`, password: 'password1' }));
ok(await A2('POST', '/api/auth/logout'));
assert.equal((await A2('GET', '/api/bootstrap')).status, 401);

// Reset
assert.equal((await A('POST', '/api/reset', { confirm: 'wrong' })).status, 400);
ok(await A('POST', '/api/reset', { confirm: 'Test A ' + tag }));
assert.equal(ok(await A('GET', '/api/bootstrap')).products.length, 0);

// Demo
const D = client();
let t = Date.now();
ok(await D('POST', '/api/demo'));
console.log('demo seed ms', Date.now() - t);
t = Date.now();
const drep = ok(await D('GET', '/api/report?days=180'));
console.log('report ms', Date.now() - t, 'rev', Math.round(drep.totals.rev), 'stores', drep.stores.length, 'low', drep.inventory.low);
assert.ok(drep.totals.rev > 100000);
const dsales = ok(await D('GET', '/api/sales?limit=50'));
assert.equal(dsales.sales.length, 50); assert.ok(dsales.more);
const counts = await q("SELECT (SELECT count(*) FROM sales s JOIN orgs o ON o.id=s.org_id WHERE o.is_demo) AS sales");
console.log('demo sales rows', counts[0].sales);

console.log('PASS: auth, isolation, concurrency, idempotency, discounts, credit, returns, purchases, transfer, report, import, team roles, reset, demo');
await closeDb();
