// Synthetic demo workspace. Each visitor gets a private copy that is deleted after 12 hours.
import { randomUUID as uid } from 'node:crypto';
import { q, tx } from './db.js';

const SPECS = [
  ['Yağ filtri', 'Filtrlər', 'MANN-FILTER', 'W 712/95', 19.50, 11.20, '4011558738600', '04E 115 561 H', 'VW Golf VII 1.4 TSI'],
  ['Yağ filtri', 'Filtrlər', 'MANN-FILTER', 'W 719/30', 24.90, 14.80, '4011558730307', '', 'Audi A3; VW Passat B3/B4'],
  ['Hava filtri', 'Filtrlər', 'MANN-FILTER', 'C 35 154', 37, 23, '4011558222000', '1K0 129 620 D', 'VW Passat B6; Tiguan I'],
  ['Salon filtri', 'Filtrlər', 'MANN-FILTER', 'CUK 2939/1', 48, 29, '4011558405304', '', 'Audi A3 8P; VW Golf V/VI'],
  ['Ön əyləc bəndi', 'Əyləc sistemi', 'Brembo', 'P 85 126', 98, 64, '8020584069935', '5Q0 698 151', 'VW Passat B8; Golf VII'],
  ['Arxa əyləc diski', 'Əyləc sistemi', 'Brembo', '08.A202.10', 125, 82, '', '', 'Toyota Corolla E150'],
  ['Mühərrik yağı 5W-30 (4L)', 'Yağ və mayelər', 'Castrol', 'EDGE-5W30-4L', 85, 56, '', '', 'Universal'],
  ['Şam', 'Elektrik sistemi', 'NGK', 'LZKAR7B-11', 17.50, 10.10, '', '22401-ED815', 'Nissan Qashqai 1.6'],
  ['Amortizator', 'Asqı və sükan', 'KYB', '339700', 142, 97, '', '', 'Toyota Corolla E150'],
  ['Stabilizator dayağı', 'Asqı və sükan', 'Lemförder', '35603 01', 46, 29, '', '', 'VW Golf VII'],
  ['Su pompası', 'Mühərrik', 'SKF', 'VKPC 81230', 105, 72, '', '', 'VW 1.4 TSI'],
  ['Generator kəməri', 'Mühərrik', 'Gates', '6PK1070', 34, 21, '', '', 'Universal'],
  ['Hava filtri', 'Filtrlər', 'Bosch', 'F 026 400 492', 32, 19, '', '5Q0 129 620 B', 'Audi A3; VW Golf VII'],
  ['Akkumulyator 60Ah', 'Elektrik sistemi', 'Varta', 'D24 560 408', 179, 126, '', '', 'Universal'],
  ['Antifriz 5L', 'Yağ və mayelər', 'Liqui Moly', 'LM-8849', 49, 29, '', '', 'Universal'],
  ['Əyləc mayesi DOT4', 'Yağ və mayelər', 'Bosch', '1 987 479 107', 21, 12, '', '', 'Universal'],
  ['Şüşəsilən dəsti', 'Aksesuarlar', 'Bosch', '3 397 007 187', 39, 24, '', '', 'VW Golf VII'],
  ['Hub rulmanı', 'Asqı və sükan', 'SKF', 'VKBA 6556', 112, 74, '', '', 'VW Golf VII'],
  ['Termostat', 'Mühərrik', 'Mahle', 'TX 182 87D', 75, 48, '', '', 'VW 1.4 TSI'],
  ['Sürət qutusu yağı 1L', 'Transmissiya', 'Motul', 'ATF-VI-1L', 32, 19, '', '', 'Universal'],
  ['Kabin filtri', 'Filtrlər', 'Mahle', 'LA 109', 28, 16, '', '', 'Hyundai Elantra'],
  ['Yanacaq filtri', 'Filtrlər', 'MANN-FILTER', 'WK 853/17', 56, 35, '4011558948603', '', 'Audi A4 B6/B7'],
  ['Mühərrik dayağı', 'Mühərrik', 'Febi', '23018', 89, 57, '', '', 'VW Passat B6'],
  ['ABS sensoru', 'Əyləc sistemi', 'Bosch', '0 265 007 896', 68, 43, '', '', 'VW Golf VI'],
];

const COLS = {
  products: ['id', 'org_id', 'store_id', 'name', 'sector', 'cat', 'brand', 'sku', 'barcode', 'oem', 'fit', 'bin', 'cost', 'price', 'stock', 'min_stock', 'archived', 'created_at', 'updated_at'],
};

async function bulk(run, table, rows) {
  for (let i = 0; i < rows.length; i += 2500) {
    await run(`INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::json)`, [JSON.stringify(rows.slice(i, i + 2500))]);
  }
}

export async function cleanupDemos() {
  await q("DELETE FROM orgs WHERE is_demo AND created_at < now() - interval '12 hours'");
  await q('DELETE FROM users u WHERE is_demo AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=u.id)');
  await q("DELETE FROM sessions WHERE expires_at < now() - interval '1 day'");
  await q("DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'");
}

export async function seedDemo(now = new Date()) {
  let seed = 927461;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const r2 = x => Math.round(x * 100) / 100;
  const orgId = uid(), userId = uid();
  const nowIso = now.toISOString();
  const sector = 'Avtomobil ehtiyat hissələri';
  const stores = [
    { id: uid(), org_id: orgId, name: 'Mağaza 1 · Babək', brand: 'AutoLine', address: 'Bakı · Babək prospekti', created_at: nowIso },
    { id: uid(), org_id: orgId, name: 'Mağaza 2 · 8-ci km', brand: 'AutoLine', address: 'Bakı · 8-ci km', created_at: nowIso },
  ];
  const customers = ['Elvin Məmmədov', 'Rəşad Quliyev', 'AvtoServis MMC', 'Nicat Həsənov'].map((name, i) => ({ id: uid(), org_id: orgId, name, phone: '+994 50 555 00 ' + (10 + i), note: i === 2 ? 'Korporativ müştəri' : '', created_at: nowIso }));
  const suppliers = ['Bakı Avto Təchizat', 'Euro Parts Distribution', 'Caspian Lubricants'].map(name => ({ id: uid(), org_id: orgId, name, phone: '+994 12 400 00 00', note: '', created_at: nowIso }));
  const products = [], sales = [], items = [], pays = [], moves = [], expenses = [], purchases = [], pitems = [], cled = [], sled = [];
  // Calendar days follow Baku time (UTC+4) so "today" in the demo is today for the visitor.
  const start = new Date(now.getTime() + 4 * 3600e3); start.setUTCHours(0, 0, 0, 0); start.setUTCDate(start.getUTCDate() - 179);
  const at = (d, h) => { const t = new Date(start); t.setUTCDate(t.getUTCDate() + d); t.setUTCHours(h - 4, int(0, 59), int(0, 59), 0); return t > now ? new Date(now - int(1, 3600) * 1000).toISOString() : t.toISOString(); };
  const move = (p, delta, type, when, note = '') => { p.stock += delta; moves.push({ id: uid(), org_id: orgId, store_id: p.store_id, product_id: p.id, user_id: userId, at: when, name: p.name, type, delta, stock_after: p.stock, note }); };

  for (const [si, store] of stores.entries()) {
    const ps = SPECS.map(([name, cat, brand, sku, price, cost, barcode, oem, fit], i) => ({
      id: uid(), org_id: orgId, store_id: store.id, name, sector, cat, brand, sku, barcode, oem, fit, bin: 'R' + (1 + Math.floor(i / 6)) + '-' + (i % 6 + 1),
      cost, price: r2(price * (si === 1 ? 1.02 : 1)), stock: 0, min_stock: i === 13 ? 2 : null, archived: false, created_at: nowIso, updated_at: nowIso,
    }));
    products.push(...ps);
    // Opening stock as a purchase
    const openId = uid(), openWhen = at(0, 8);
    let openTotal = 0;
    for (const p of ps) { const qn = int(12, 44); openTotal += qn * p.cost; pitems.push({ id: uid(), purchase_id: openId, org_id: orgId, product_id: p.id, name: p.name, qty: qn, cost: p.cost }); move(p, qn, 'Mədaxil', openWhen, 'İlkin mədaxil'); }
    purchases.push({ id: openId, org_id: orgId, store_id: store.id, supplier_id: suppliers[0].id, user_id: userId, at: openWhen, doc_no: 'QF-' + (100 + si), total: r2(openTotal), paid: r2(openTotal), note: 'İlkin mədaxil' });
    sled.push({ id: uid(), org_id: orgId, supplier_id: suppliers[0].id, user_id: userId, at: openWhen, type: 'purchase', amount: r2(openTotal), method: '', purchase_id: openId, note: 'Mədaxil' });
    sled.push({ id: uid(), org_id: orgId, supplier_id: suppliers[0].id, user_id: userId, at: openWhen, type: 'payment', amount: -r2(openTotal), method: 'bank', purchase_id: openId, note: 'Ödəniş' });

    for (let d = 0; d < 180; d++) {
      const wave = [0.86, 1.08, 0.94, 1.23, 1.09, 1.38][Math.floor(d / 30)];
      const day = new Date(start); day.setUTCDate(day.getUTCDate() + d);
      const weekend = day.getUTCDay() === 0 ? 0.62 : day.getUTCDay() === 6 ? 1.16 : 1;
      const count = Math.max(1, Math.round((si === 0 ? 8 : 5) * wave * weekend * (0.65 + rnd() * 0.65)));
      if (d % 30 === 0) for (const [category, note, value] of [['İcarə', 'Mağaza icarəsi', si === 0 ? 1400 : 950], ['Əmək haqqı', 'İşçi heyəti', si === 0 ? 2200 : 1600], ['Kommunal', 'Kommunal xidmətlər', int(105, 195)], ['Marketinq', 'Reklam və tanıtım', int(120, 420)]])
        expenses.push({ id: uid(), org_id: orgId, store_id: store.id, user_id: userId, at: at(d, 9), category, note, amount: value });
      if (d % 7 === 0) expenses.push({ id: uid(), org_id: orgId, store_id: store.id, user_id: userId, at: at(d, 10), category: 'Logistika', note: 'Məhsul çatdırılması', amount: int(55, 170) });
      let restock = null;
      for (let j = 0; j < count; j++) {
        const when = at(d, 10 + Math.floor(j * 9 / count));
        const saleId = uid(), used = new Set(), lines = [];
        for (let k = 0, n = int(1, 3); k < n; k++) {
          const p = ps[int(0, ps.length - 1)];
          if (used.has(p.id)) continue;
          used.add(p.id);
          const qty = int(1, rnd() < 0.15 ? 4 : 2);
          if (p.stock < qty + 3) {
            if (!restock) {
              const sup = suppliers[int(0, suppliers.length - 1)];
              restock = { id: uid(), org_id: orgId, store_id: store.id, supplier_id: sup.id, user_id: userId, at: at(d, 9), doc_no: 'QF-' + int(1000, 9999), total: 0, paid: 0, note: '' };
              purchases.push(restock);
            }
            const qn = int(16, 42);
            restock.total = r2(restock.total + qn * p.cost);
            pitems.push({ id: uid(), purchase_id: restock.id, org_id: orgId, product_id: p.id, name: p.name, qty: qn, cost: p.cost });
            move(p, qn, 'Mədaxil', restock.at, restock.doc_no);
          }
          const disc = rnd() < 0.12 ? r2(p.price * qty * 0.05) : 0;
          lines.push({ p, qty, disc, total: r2(p.price * qty - disc) });
          move(p, -qty, 'Satış', when);
        }
        const total = r2(lines.reduce((s, l) => s + l.total, 0)), subtotal = r2(lines.reduce((s, l) => s + l.p.price * l.qty, 0));
        const credit = rnd() < 0.05 ? customers[int(0, customers.length - 1)] : null;
        sales.push({ id: saleId, org_id: orgId, store_id: store.id, user_id: userId, customer_id: credit?.id || null, receipt_no: 0, at: when, subtotal, discount: r2(subtotal - total), total, cost: r2(lines.reduce((s, l) => s + l.p.cost * l.qty, 0)), returned_total: 0, status: 'completed' });
        for (const l of lines) items.push({ id: uid(), sale_id: saleId, org_id: orgId, product_id: l.p.id, name: l.p.name, brand: l.p.brand, sku: l.p.sku, qty: l.qty, price: l.p.price, discount: l.disc, total: l.total, cost: l.p.cost, returned_qty: 0 });
        const method = credit ? 'credit' : rnd() < 0.57 ? 'card' : 'cash';
        pays.push({ id: uid(), sale_id: saleId, org_id: orgId, method, amount: total });
        if (credit) {
          cled.push({ id: uid(), org_id: orgId, customer_id: credit.id, store_id: store.id, user_id: userId, at: when, type: 'sale', amount: total, method: '', sale_id: saleId, note: 'Nisyə satış' });
          if (d < 170 && rnd() < 0.7) cled.push({ id: uid(), org_id: orgId, customer_id: credit.id, store_id: store.id, user_id: userId, at: at(Math.min(179, d + int(3, 9)), 17), type: 'payment', amount: -total, method: 'cash', sale_id: null, note: 'Borc ödənişi' });
        }
      }
      if (restock) {
        restock.paid = rnd() < 0.75 ? restock.total : r2(restock.total * 0.5);
        sled.push({ id: uid(), org_id: orgId, supplier_id: restock.supplier_id, user_id: userId, at: restock.at, type: 'purchase', amount: restock.total, method: '', purchase_id: restock.id, note: 'Mədaxil ' + restock.doc_no });
        sled.push({ id: uid(), org_id: orgId, supplier_id: restock.supplier_id, user_id: userId, at: restock.at, type: 'payment', amount: -restock.paid, method: 'bank', purchase_id: restock.id, note: 'Ödəniş' });
      }
    }
    // Realistic low-stock alerts via inventory count
    for (const p of ps.filter((_, i) => i === 3 || i === 12 || i === 19)) move(p, int(0, 4) - p.stock, 'Qalıq düzəlişi', new Date(now - 7200e3).toISOString(), 'İnventarizasiya');
  }
  sales.sort((a, b) => a.at.localeCompare(b.at)).forEach((s, i) => { s.receipt_no = i + 1; });

  await tx(async run => {
    await run('INSERT INTO orgs (id,name,sector,legal_name,voen,address,phone,is_demo,next_receipt_no) VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8)',
      [orgId, 'AutoLine (Demo)', sector, 'AutoLine MMC', '1234567890', 'Bakı, Babək prospekti 10', '+994 12 555 00 00', sales.length + 1]);
    await run("INSERT INTO users (id,email,name,password_hash,is_demo) VALUES ($1,$2,'Demo istifadəçi','!',true)", [userId, 'demo-' + userId + '@demo.invalid']);
    await run("INSERT INTO memberships (org_id,user_id,role) VALUES ($1,$2,'owner')", [orgId, userId]);
    await bulk(run, 'stores', stores);
    await bulk(run, 'customers', customers);
    await bulk(run, 'suppliers', suppliers);
    await bulk(run, 'products', products.map(p => Object.fromEntries(COLS.products.map(k => [k, p[k]]))));
    await bulk(run, 'sales', sales);
    await bulk(run, 'sale_items', items);
    await bulk(run, 'sale_payments', pays);
    await bulk(run, 'purchases', purchases);
    await bulk(run, 'purchase_items', pitems);
    await bulk(run, 'supplier_ledger', sled);
    await bulk(run, 'customer_ledger', cled);
    await bulk(run, 'moves', moves);
    await bulk(run, 'expenses', expenses);
  });
  return { orgId, userId };
}
